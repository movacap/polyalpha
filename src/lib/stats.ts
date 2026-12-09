import { ASSET_CLASSES, getMarket } from '../data/markets'
import type { Prediction } from '../types'
import { computeScore, type ScoreBreakdown, type ScoredItem } from './score'
import { horizonBucket } from './timeframes'
import type { Evaluation } from './tracking'

export interface BucketStats {
  key: string
  label: string
  count: number
  directionRate: number
  targetRate: number
}

export interface TraderStats {
  breakdown: ScoreBreakdown
  byAsset: BucketStats[]
  byHorizon: BucketStats[]
  history: { label: string; score: number }[]
  active: number
  total: number
  successful: number
  expired: number
}

function bucket(items: ScoredItem[], keyOf: (i: ScoredItem) => string, labels: { key: string; label: string }[]): BucketStats[] {
  return labels
    .map(({ key, label }) => {
      const xs = items.filter((i) => i.evaluation.resolved && keyOf(i) === key)
      const dir = xs.filter((i) => i.evaluation.directionCorrect != null)
      return {
        key,
        label,
        count: xs.length,
        directionRate: dir.length ? dir.filter((i) => i.evaluation.directionCorrect).length / dir.length : 0,
        targetRate: xs.length ? xs.filter((i) => i.evaluation.targetHit).length / xs.length : 0,
      }
    })
    .filter((b) => b.count > 0)
}

const HORIZONS = ['≤ 4H', '24H', '7D', '30D', '90D', '1Y'].map((k) => ({ key: k, label: k }))

export function computeTraderStats(preds: Prediction[], evalOf: (p: Prediction) => Evaluation, now = Date.now()): TraderStats {
  const items: ScoredItem[] = preds.map((p) => ({ prediction: p, evaluation: evalOf(p), market: getMarket(p.marketSymbol) }))
  const breakdown = computeScore(items)
  const history: { label: string; score: number }[] = []
  const d = new Date(now)
  for (let m = 11; m >= 0; m--) {
    const end = Date.UTC(d.getUTCFullYear(), d.getUTCMonth() - m + 1, 1)
    const upTo = items.filter((i) => Date.parse(i.prediction.expiresAt) <= end && i.evaluation.resolved)
    const label = new Date(end - 1).toISOString().slice(0, 7)
    history.push({ label, score: upTo.length ? computeScore(upTo).score : 0 })
  }
  return {
    breakdown,
    byAsset: bucket(items, (i) => getMarket(i.prediction.marketSymbol).assetClass, ASSET_CLASSES.map((a) => ({ key: a.id, label: a.label }))),
    byHorizon: bucket(items, (i) => horizonBucket(Date.parse(i.prediction.expiresAt) - Date.parse(i.prediction.publishedAt)), HORIZONS),
    history,
    active: items.filter((i) => i.evaluation.status === 'active').length,
    successful: items.filter((i) => i.evaluation.status === 'successful').length,
    expired: items.filter((i) => i.evaluation.status === 'expired').length,
    total: items.length,
  }
}

/** Revenue split: 80 % trader / 20 % PolyAlpha. */
export const REVENUE_SPLIT = { trader: 0.8, platform: 0.2 } as const
export const traderMonthlyRevenue = (subscribers: number, price: number) => subscribers * price * REVENUE_SPLIT.trader
