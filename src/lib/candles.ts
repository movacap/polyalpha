/**
 * Candle aggregation from a price series. Pure and deterministic.
 * Real OHLC from the market data provider replaces this aggregation in production;
 * with the simulated hourly series, each hour is one close and higher intervals
 * aggregate those closes into open / high / low / close.
 */
import type { PricePoint } from '../types'

export interface Candle {
  /** Bucket start, epoch milliseconds (UTC). */
  t: number
  open: number
  high: number
  low: number
  close: number
}

export const INTERVALS = [
  { id: '1H', ms: 3600_000 },
  { id: '4H', ms: 4 * 3600_000 },
  { id: '1D', ms: 86_400_000 },
  { id: '1W', ms: 7 * 86_400_000 },
  { id: '1M', ms: 30 * 86_400_000 },
] as const
export type IntervalId = (typeof INTERVALS)[number]['id']
export const intervalMs = (id: IntervalId) => INTERVALS.find((i) => i.id === id)!.ms

/** Monday-aligned weeks and 30-day months keep buckets simple and timezone-free. */
export const bucketOf = (t: number, ms: number) => Math.floor(t / ms) * ms

/** Aggregates points in [from, to] into candles; `live` (if given) extends the last candle up to `now`. */
export function toCandles(series: PricePoint[], ms: number, from: number, to: number, live?: { t: number; p: number }): Candle[] {
  const out: Candle[] = []
  let prevClose: number | null = null
  const push = (t: number, p: number) => {
    const b = bucketOf(t, ms)
    const last = out[out.length - 1]
    if (last && last.t === b) {
      last.high = Math.max(last.high, p)
      last.low = Math.min(last.low, p)
      last.close = p
    } else {
      const open: number = prevClose ?? p
      out.push({ t: b, open, high: Math.max(open, p), low: Math.min(open, p), close: p })
    }
    prevClose = p
  }
  for (const pt of series) {
    if (pt.t < from) {
      prevClose = pt.p
      continue
    }
    if (pt.t > to) break
    push(pt.t, pt.p)
  }
  if (live && live.t >= from) push(live.t, live.p)
  return out
}

/** Picks the default interval so the prediction's life spans a readable number of candles. */
export function defaultInterval(horizonMs: number): IntervalId {
  if (horizonMs <= 3 * 86_400_000) return '1H'
  if (horizonMs <= 45 * 86_400_000) return '4H'
  if (horizonMs <= 200 * 86_400_000) return '1D'
  return '1W'
}

export interface LevelLabel {
  keys: string[]
  price: number
  /** Combined label text, e.g. "Target · S1". */
  name: string
}

/** Merges levels that sit at (almost) the same price so no information is lost and labels never collide. */
export function mergeLevels(levels: { key: string; price: number }[], tolerance = 0.0005): LevelLabel[] {
  const sorted = [...levels].sort((a, b) => b.price - a.price)
  const out: LevelLabel[] = []
  for (const l of sorted) {
    const last = out[out.length - 1]
    if (last && Math.abs(last.price - l.price) / l.price <= tolerance) {
      last.keys.push(l.key)
      last.name = last.keys.join(' · ')
    } else {
      out.push({ keys: [l.key], price: l.price, name: l.key })
    }
  }
  return out
}

/** Pushes label y-positions apart (min gap) while keeping their order. Returns new positions. */
export function spreadLabels(ys: number[], minGap: number, top: number, bottom: number): number[] {
  const out = [...ys]
  for (let i = 1; i < out.length; i++) if (out[i] - out[i - 1] < minGap) out[i] = out[i - 1] + minGap
  if (out.length && out[out.length - 1] > bottom) {
    out[out.length - 1] = bottom
    for (let i = out.length - 2; i >= 0; i--) if (out[i + 1] - out[i] < minGap) out[i] = out[i + 1] - minGap
  }
  if (out.length && out[0] < top) {
    out[0] = top
    for (let i = 1; i < out.length; i++) if (out[i] - out[i - 1] < minGap) out[i] = out[i - 1] + minGap
  }
  return out
}
