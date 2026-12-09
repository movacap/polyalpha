/**
 * PolyAlpha Technical Score — "tech-v1.0" (0–100), separate from the PolyAlpha Score.
 * It measures how well a trader's support and resistance levels hold.
 *
 * Eligible test: a level whose status is VALIDATED or BROKEN and whose distance
 * from the reference is not trivial (z ≥ 0.10 σ of the horizon).
 * Untested and unresolved levels are never counted as successes or failures.
 *
 *   weight      wᵢ = min(zᵢ, 3) × uᵢ, uᵢ = 1 / size of its duplicate cluster
 *               (same trader, market and side, overlapping lifetime, prices within 2 tol)
 *   accuracy    A_side = Σ wᵢ·validatedᵢ / Σ wᵢ, shrunk: A* = (n·A + k·p₀)/(n + k), k = 10, p₀ = 0.35
 *   reaction    R = mean over ALL eligible tests of min(1, max reaction / (3 × reaction threshold)), broken = 0
 *   precision   P = mean over ALL eligible tests of the placement precision, broken = 0
 *   difficulty  D = min(1, weighted mean z / 1.5)
 *   consistency C = 1 − stdev(monthly accuracy) / 0.5 (months with ≥ 3 tests; neutral 0.5 otherwise)
 *   coverage    V = tested levels / published non-trivial levels of resolved predictions
 *   A*          = mean of A*_support and A*_resistance
 *
 *   Score = 100 × (0.225 A*_support + 0.225 A*_resistance + 0.10 R + 0.10 P + 0.10 D·A* + 0.10 C·A* + 0.15 V)
 *
 * Difficulty and consistency only earn points in proportion to accuracy: being
 * consistently wrong on hard levels is not a skill. The backtest checks that
 * random levels stay far below a skilled analyst.
 *
 * Official only with ≥ 20 eligible tests over ≥ 5 predictions; otherwise provisional.
 * Unreachable levels lower the coverage, levels glued to the price are trivial,
 * and repeating the same level is discounted, so none of them can inflate the score.
 */
import { LEVEL_ORDER, type LevelEvaluation } from './levelEngine.ts'
import type { LevelKey } from './validation.ts'

export const TECH_METHOD = {
  version: 'tech-v1.0',
  levelMethod: 'levels-v1.0',
  params: {
    trivialZ: 0.1,
    maxZ: 3,
    priorK: 10,
    prior: 0.35,
    minMonthlySample: 3,
    officialMinTests: 20,
    officialMinPredictions: 5,
    weights: { support: 0.225, resistance: 0.225, reaction: 0.1, precision: 0.1, difficulty: 0.1, consistency: 0.1, coverage: 0.15 },
  },
} as const

export interface TechItem {
  predictionId: string
  traderId: string
  market: string
  publishedAt: number
  expiresAt: number
  /** Whether the prediction has expired (only then do untested levels count against coverage). */
  resolved: boolean
  levels: LevelEvaluation[]
}

export interface LevelStat {
  key: LevelKey
  published: number
  tested: number
  validated: number
  broken: number
  /** validated / (validated + broken) on eligible tests; null when nothing was tested. */
  accuracy: number | null
}

export interface TechnicalBreakdown {
  score: number
  official: boolean
  provisional: boolean
  supportAccuracy: number | null
  resistanceAccuracy: number | null
  adjustedSupport: number
  adjustedResistance: number
  reaction: number
  precision: number
  difficulty: number
  consistency: number
  coverage: number
  perLevel: LevelStat[]
  published: number
  tested: number
  validated: number
  broken: number
  untested: number
  unresolved: number
  pending: number
  trivialExcluded: number
  duplicatesDiscounted: number
  eligibleTests: number
  predictionsWithLevels: number
  methodVersion: string
}

const clamp01 = (x: number) => Math.max(0, Math.min(1, x))
const isTested = (l: LevelEvaluation) => l.touches > 0

function duplicateFactors(items: TechItem[]) {
  type Rep = { trader: string; market: string; side: string; price: number; tol: number; until: number; size: number }
  const reps: Rep[] = []
  const of = new Map<string, Rep>()
  const sorted = [...items].sort((a, b) => a.publishedAt - b.publishedAt)
  for (const it of sorted) {
    for (const l of it.levels) {
      let rep = reps.find((r) => r.trader === it.traderId && r.market === it.market && r.side === l.side && it.publishedAt < r.until && Math.abs(l.price - r.price) / r.price <= 2 * Math.max(r.tol, l.tolerance))
      if (!rep) {
        rep = { trader: it.traderId, market: it.market, side: l.side, price: l.price, tol: l.tolerance, until: it.expiresAt, size: 0 }
        reps.push(rep)
      }
      rep.size++
      of.set(`${it.predictionId}:${l.key}`, rep)
    }
  }
  return (id: string, key: string) => 1 / (of.get(`${id}:${key}`)?.size ?? 1)
}

export function computeTechnicalScore(items: TechItem[]): TechnicalBreakdown {
  const P = TECH_METHOD.params
  const withLevels = items.filter((i) => i.levels.length > 0)
  const u = duplicateFactors(withLevels)
  const side = { support: { w: 0, wv: 0, n: 0, v: 0 }, resistance: { w: 0, wv: 0, n: 0, v: 0 } }
  const per = new Map<LevelKey, LevelStat>(LEVEL_ORDER.map((k) => [k, { key: k, published: 0, tested: 0, validated: 0, broken: 0, accuracy: null }]))
  const monthly = new Map<string, { w: number; wv: number; n: number }>()
  let sumW = 0
  let sumWZ = 0
  let reaction = 0
  let precision = 0
  let trivial = 0
  let dup = 0
  let eligible = 0
  let coveragePublished = 0
  let coverageTested = 0
  const counts = { published: 0, tested: 0, validated: 0, broken: 0, untested: 0, unresolved: 0, pending: 0 }
  const eligiblePredictions = new Set<string>()

  for (const it of withLevels) {
    for (const l of it.levels) {
      const st = per.get(l.key)!
      st.published++
      counts.published++
      if (isTested(l)) {
        counts.tested++
        st.tested++
      }
      if (l.status === 'validated') counts.validated++
      else if (l.status === 'broken') counts.broken++
      else if (l.status === 'untested') counts.untested++
      else if (l.status === 'unresolved') counts.unresolved++
      else counts.pending++

      const trivialLevel = l.distanceZ < P.trivialZ
      if (trivialLevel) trivial++
      const final = l.status === 'validated' || l.status === 'broken'
      if (!trivialLevel && (it.resolved || final)) {
        coveragePublished++
        if (isTested(l)) coverageTested++
      }
      if (!final || trivialLevel) continue

      const ui = u(it.predictionId, l.key)
      if (ui < 1) dup++
      const z = Math.min(l.distanceZ, P.maxZ)
      const w = z * ui
      const v = l.status === 'validated' ? 1 : 0
      side[l.side].w += w
      side[l.side].wv += w * v
      side[l.side].n++
      side[l.side].v += v
      sumW += w
      sumWZ += w * z
      eligible++
      eligiblePredictions.add(it.predictionId)
      if (v) {
        st.validated++
        reaction += clamp01(l.maxReactionPct / (3 * l.reactionThreshold))
        precision += l.precision ?? 0
      } else st.broken++
      const month = new Date(it.publishedAt).toISOString().slice(0, 7)
      const m = monthly.get(month) ?? { w: 0, wv: 0, n: 0 }
      m.w += w
      m.wv += w * v
      m.n++
      monthly.set(month, m)
    }
  }
  for (const st of per.values()) st.accuracy = st.validated + st.broken > 0 ? st.validated / (st.validated + st.broken) : null

  const shrink = (s: { w: number; wv: number }) => (s.wv + P.priorK * P.prior) / (s.w + P.priorK)
  const raw = (s: { n: number; v: number }) => (s.n > 0 ? s.v / s.n : null)
  const adjS = shrink(side.support)
  const adjR = shrink(side.resistance)
  const R = eligible ? reaction / eligible : 0
  const Pr = eligible ? precision / eligible : 0
  const Astar = (adjS + adjR) / 2
  const D = sumW > 0 ? clamp01(sumWZ / sumW / 1.5) : 0
  const monthAcc = [...monthly.values()].filter((m) => m.n >= P.minMonthlySample && m.w > 0).map((m) => m.wv / m.w)
  let C = 0.5
  if (monthAcc.length >= 2) {
    const mean = monthAcc.reduce((a, b) => a + b, 0) / monthAcc.length
    const sd = Math.sqrt(monthAcc.reduce((a, b) => a + (b - mean) ** 2, 0) / monthAcc.length)
    C = clamp01(1 - sd / 0.5)
  }
  const V = coveragePublished ? coverageTested / coveragePublished : 0
  const W = P.weights
  const score = eligible === 0 ? 0 : Math.round(1000 * (W.support * adjS + W.resistance * adjR + W.reaction * R + W.precision * Pr + W.difficulty * D * Astar + W.consistency * C * Astar + W.coverage * V)) / 10
  const official = eligible >= P.officialMinTests && eligiblePredictions.size >= P.officialMinPredictions

  return {
    score,
    official,
    provisional: !official,
    supportAccuracy: raw(side.support),
    resistanceAccuracy: raw(side.resistance),
    adjustedSupport: adjS,
    adjustedResistance: adjR,
    reaction: R,
    precision: Pr,
    difficulty: D,
    consistency: C,
    coverage: V,
    perLevel: [...per.values()],
    ...counts,
    trivialExcluded: trivial,
    duplicatesDiscounted: dup,
    eligibleTests: eligible,
    predictionsWithLevels: withLevels.length,
    methodVersion: TECH_METHOD.version,
  }
}
