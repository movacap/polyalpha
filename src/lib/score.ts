/**
 * PolyAlpha Score — transparent methodology (0–100).
 *
 * For every resolved prediction i:
 *   difficulty  zᵢ = |target − ref| / ref  ÷  (σ_asset · √(horizon in years))
 *               i.e. how many standard deviations of normal market noise the call requires.
 *   weight      wᵢ = clamp(zᵢ, 0, 3) · uᵢ  — predictions with zᵢ < 0.25 are TRIVIAL and get wᵢ = 0.
 *               uᵢ = 1 / (number of near-duplicate predictions in the same cluster)
 *               (same market, same direction, overlapping lifetime, targets within 1 σ).
 *   points      pᵢ = 0.35 · direction correct + 0.65 · (target hit ? 1 : 0.5 · max progress)
 *
 *   Accuracy    A = Σ wᵢ pᵢ / Σ wᵢ
 *   Confidence  A* = (n_eff · A + k · prior) / (n_eff + k), with n_eff = Σ wᵢ, k = 15, prior = 0.30
 *               (small samples are pulled toward a low prior — luck on 3 calls cannot score 90).
 *   Consistency C = 1 − stdev(monthly A) / 0.5, clamped to [0, 1]; months with < 3 calls ignored;
 *               fewer than 2 months → C = 0.5 (neutral).
 *   Difficulty  D = min(1, weighted mean z / 1.5)
 *
 *   Score = 100 · (0.70 · A* + 0.15 · C + 0.15 · D)
 *
 * A trader with fewer than 10 scored predictions is marked "provisional".
 */
import type { Market, Prediction } from '../types'
import type { Evaluation } from './tracking'

export const SCORE_PARAMS = {
  trivialZ: 0.25,
  maxZ: 3,
  directionWeight: 0.35,
  targetWeight: 0.65,
  priorK: 15,
  prior: 0.3,
  minMonthlySample: 3,
  weights: { accuracy: 0.7, consistency: 0.15, difficulty: 0.15 },
  provisionalBelow: 10,
} as const

const YEAR_MS = 365 * 24 * 3600 * 1000

export interface ScoredItem {
  prediction: Prediction
  evaluation: Evaluation
  market: Pick<Market, 'annualVol'>
}

export function difficulty(p: Prediction, annualVol: number): number {
  const move = Math.abs(p.targetPrice - p.referencePrice) / p.referencePrice
  const years = Math.max(1 / (365 * 24), (Date.parse(p.expiresAt) - Date.parse(p.publishedAt)) / YEAR_MS)
  const expected = annualVol * Math.sqrt(years)
  return expected > 0 ? move / expected : 0
}

export function points(e: Evaluation): number {
  const dir = e.directionCorrect ? 1 : 0
  const tgt = e.targetHit ? 1 : 0.5 * e.maxProgress
  return SCORE_PARAMS.directionWeight * dir + SCORE_PARAMS.targetWeight * tgt
}

/** Groups near-duplicate predictions; returns uniqueness factor uᵢ per prediction id. */
export function duplicateFactors(items: ScoredItem[]): Map<string, number> {
  const clusterOf = new Map<string, number>()
  const clusterSize: number[] = []
  const sorted = [...items].sort((a, b) => Date.parse(a.prediction.publishedAt) - Date.parse(b.prediction.publishedAt))
  const reps: ScoredItem[] = []
  for (const it of sorted) {
    const p = it.prediction
    const sigma = it.market.annualVol * Math.sqrt(Math.max(1 / 8760, (Date.parse(p.expiresAt) - Date.parse(p.publishedAt)) / YEAR_MS))
    let found = -1
    for (let c = 0; c < reps.length; c++) {
      const q = reps[c].prediction
      if (q.marketSymbol !== p.marketSymbol || q.direction !== p.direction || q.authorId !== p.authorId) continue
      const overlap = Date.parse(p.publishedAt) < Date.parse(q.expiresAt)
      const close = Math.abs(p.targetPrice / p.referencePrice - q.targetPrice / q.referencePrice) <= sigma
      if (overlap && close) {
        found = c
        break
      }
    }
    if (found === -1) {
      reps.push(it)
      clusterSize.push(1)
      found = reps.length - 1
    } else {
      clusterSize[found]++
    }
    clusterOf.set(p.id, found)
  }
  const out = new Map<string, number>()
  for (const [id, c] of clusterOf) out.set(id, 1 / clusterSize[c])
  return out
}

export interface ScoreBreakdown {
  score: number
  provisional: boolean
  accuracy: number
  adjustedAccuracy: number
  consistency: number
  difficulty: number
  effectiveSample: number
  resolved: number
  scored: number
  trivialExcluded: number
  duplicatesDiscounted: number
  directionRate: number
  targetRate: number
}

const clamp01 = (x: number) => Math.max(0, Math.min(1, x))

export function computeScore(items: ScoredItem[]): ScoreBreakdown {
  const resolved = items.filter((i) => i.evaluation.resolved)
  const dup = duplicateFactors(resolved)
  let sumW = 0
  let sumWP = 0
  let sumWZ = 0
  let trivial = 0
  let dupCount = 0
  let scored = 0
  const monthly = new Map<string, { w: number; wp: number; n: number }>()

  for (const it of resolved) {
    const z = difficulty(it.prediction, it.market.annualVol)
    const u = dup.get(it.prediction.id) ?? 1
    if (u < 1) dupCount++
    if (z < SCORE_PARAMS.trivialZ) {
      trivial++
      continue
    }
    const w = Math.min(z, SCORE_PARAMS.maxZ) * u
    const pt = points(it.evaluation)
    sumW += w
    sumWP += w * pt
    sumWZ += w * Math.min(z, SCORE_PARAMS.maxZ)
    scored++
    const month = it.prediction.publishedAt.slice(0, 7)
    const m = monthly.get(month) ?? { w: 0, wp: 0, n: 0 }
    m.w += w
    m.wp += w * pt
    m.n++
    monthly.set(month, m)
  }

  const A = sumW > 0 ? sumWP / sumW : 0
  const k = SCORE_PARAMS.priorK
  const adjusted = (sumW * A + k * SCORE_PARAMS.prior) / (sumW + k)
  const monthAcc = [...monthly.values()].filter((m) => m.n >= SCORE_PARAMS.minMonthlySample && m.w > 0).map((m) => m.wp / m.w)
  let C = 0.5
  if (monthAcc.length >= 2) {
    const mean = monthAcc.reduce((a, b) => a + b, 0) / monthAcc.length
    const sd = Math.sqrt(monthAcc.reduce((a, b) => a + (b - mean) ** 2, 0) / monthAcc.length)
    C = clamp01(1 - sd / 0.5)
  }
  const D = sumW > 0 ? clamp01(sumWZ / sumW / 1.5) : 0
  const W = SCORE_PARAMS.weights
  const score = scored === 0 ? 0 : Math.round(100 * (W.accuracy * adjusted + W.consistency * C + W.difficulty * D) * 10) / 10

  const dirKnown = resolved.filter((i) => i.evaluation.directionCorrect != null)
  return {
    score,
    provisional: scored < SCORE_PARAMS.provisionalBelow,
    accuracy: A,
    adjustedAccuracy: adjusted,
    consistency: C,
    difficulty: D,
    effectiveSample: sumW,
    resolved: resolved.length,
    scored,
    trivialExcluded: trivial,
    duplicatesDiscounted: dupCount,
    directionRate: dirKnown.length ? dirKnown.filter((i) => i.evaluation.directionCorrect).length / dirKnown.length : 0,
    targetRate: resolved.length ? resolved.filter((i) => i.evaluation.targetHit).length / resolved.length : 0,
  }
}
