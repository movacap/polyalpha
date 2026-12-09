/**
 * Prediction tracking: measures a locked prediction against market data.
 * Pure function — given the same price series it always returns the same result,
 * which makes every outcome independently verifiable.
 */
import { LEVEL_KEYS, type LevelKey } from '../../supabase/functions/_shared/validation'
import type { Prediction, PredictionStatus, PricePoint } from '../types'

export interface LevelEvolution {
  key: LevelKey
  value: number
  touched: boolean
  touchedAt: number | null
}

export interface Evaluation {
  status: PredictionStatus
  currentPrice: number
  /** Signed progress toward the target: 1 = target reached, 0 = at reference, negative = moving against. Clamped to [-1, 1]. */
  progress: number
  /** Best progress reached during the life of the prediction, clamped to [0, 1]. */
  maxProgress: number
  timeRemainingMs: number
  targetHit: boolean
  targetHitAt: number | null
  /** null while still pending. */
  directionCorrect: boolean | null
  priceAtExpiry: number | null
  resolved: boolean
  levels: LevelEvolution[]
}

const favorable = (p: Prediction, price: number) =>
  p.direction === 'BUY' ? price - p.referencePrice : p.referencePrice - price

/** Binary search: index of the first point with t >= time. */
export function lowerBound(series: PricePoint[], time: number) {
  let lo = 0
  let hi = series.length
  while (lo < hi) {
    const mid = (lo + hi) >> 1
    if (series[mid].t < time) lo = mid + 1
    else hi = mid
  }
  return lo
}

export function evaluatePrediction(p: Prediction, series: PricePoint[], now: number, livePrice?: number): Evaluation {
  const start = Date.parse(p.publishedAt)
  const expiry = Date.parse(p.expiresAt)
  const end = Math.min(now, expiry)
  const distance = Math.abs(p.targetPrice - p.referencePrice)

  let targetHitAt: number | null = null
  let maxFav = 0
  let last: number = p.referencePrice
  const levelState = LEVEL_KEYS.filter((k) => p.levels[k] != null).map((k) => ({
    key: k,
    value: p.levels[k] as number,
    touched: false,
    touchedAt: null as number | null,
  }))

  const visit = (t: number, price: number) => {
    last = price
    maxFav = Math.max(maxFav, favorable(p, price))
    if (targetHitAt == null) {
      const hit = p.direction === 'BUY' ? price >= p.targetPrice : price <= p.targetPrice
      if (hit) targetHitAt = t
    }
    for (const l of levelState) {
      if (!l.touched) {
        const isRes = l.key.startsWith('r')
        if (isRes ? price >= l.value : price <= l.value) {
          l.touched = true
          l.touchedAt = t
        }
      }
    }
  }

  for (let i = lowerBound(series, start + 1); i < series.length && series[i].t <= end; i++) {
    visit(series[i].t, series[i].p)
  }
  const isLive = now < expiry
  if (isLive && livePrice != null) visit(now, livePrice)

  const targetHit = targetHitAt != null
  const expired = now >= expiry
  const priceAtExpiry = expired ? last : null
  const directionCorrect = targetHit ? true : expired ? favorable(p, last) > 0 : null
  const status: PredictionStatus = targetHit ? 'successful' : expired ? 'expired' : 'active'
  const progress = Math.max(-1, Math.min(1, favorable(p, last) / distance))

  return {
    status,
    currentPrice: last,
    progress: targetHit ? 1 : progress,
    maxProgress: Math.max(0, Math.min(1, maxFav / distance)),
    timeRemainingMs: Math.max(0, expiry - now),
    targetHit,
    targetHitAt,
    directionCorrect,
    priceAtExpiry,
    resolved: targetHit || expired,
    levels: levelState,
  }
}
