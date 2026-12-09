import { computeTechnicalScore, type TechItem, type TechnicalBreakdown } from '../../supabase/functions/_shared/technicalScore'
import { ASSET_CLASSES, getMarket } from '../data/markets'
import type { AssetClass, Prediction } from '../types'
import { evaluateLevelsOf } from './evaluations'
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
  technical: TechnicalBreakdown
  /** Cumulative technical accuracy at the end of each of the last 12 months (null = nothing tested yet). */
  technicalHistory: { label: string; support: number | null; resistance: number | null; overall: number | null }[]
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
  const tech: TechItem[] = preds.map((p) => ({
    predictionId: p.id,
    traderId: p.authorId,
    market: p.marketSymbol,
    publishedAt: Date.parse(p.publishedAt),
    expiresAt: Date.parse(p.expiresAt),
    resolved: Date.parse(p.expiresAt) <= now,
    levels: evaluateLevelsOf(p),
  }))
  const history: { label: string; score: number }[] = []
  const technicalHistory: TraderStats['technicalHistory'] = []
  const d = new Date(now)
  for (let m = 11; m >= 0; m--) {
    const end = Date.UTC(d.getUTCFullYear(), d.getUTCMonth() - m + 1, 1)
    const upTo = items.filter((i) => Date.parse(i.prediction.expiresAt) <= end && i.evaluation.resolved)
    const label = new Date(end - 1).toISOString().slice(0, 7)
    history.push({ label, score: upTo.length ? computeScore(upTo).score : 0 })
    const t = computeTechnicalScore(tech.filter((x) => x.expiresAt <= end))
    const tested = t.validated + t.broken
    technicalHistory.push({ label, support: t.supportAccuracy, resistance: t.resistanceAccuracy, overall: tested ? t.validated / tested : null })
  }
  return {
    breakdown,
    technical: computeTechnicalScore(tech),
    technicalHistory,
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

/* ------------------------------------------------------------------ */
/* Leaderboard filters                                                 */
/* ------------------------------------------------------------------ */
export type Period = 'all' | '30d' | '90d' | '1y'
export interface BoardFilter {
  market?: string
  assetClass?: AssetClass
  horizon?: string
  period?: Period
}
const PERIOD_MS: Record<Exclude<Period, 'all'>, number> = { '30d': 30 * 864e5, '90d': 90 * 864e5, '1y': 365 * 864e5 }
export const HORIZON_BUCKETS = HORIZONS.map((h) => h.key)

export function filterPredictions(preds: Prediction[], f: BoardFilter, now = Date.now()): Prediction[] {
  return preds.filter((p) => {
    if (f.market && p.marketSymbol !== f.market) return false
    if (f.assetClass && getMarket(p.marketSymbol).assetClass !== f.assetClass) return false
    if (f.horizon && horizonBucket(Date.parse(p.expiresAt) - Date.parse(p.publishedAt)) !== f.horizon) return false
    if (f.period && f.period !== 'all' && Date.parse(p.publishedAt) < now - PERIOD_MS[f.period]) return false
    return true
  })
}
