/**
 * PolAlpha Consensus — collective market intelligence engine ("consensus-v1.0").
 * Pure and deterministic; shared by the app, the consensus job and the backtest.
 *
 * Consensus is built from independently tracked trader predictions, never from
 * money. It measures what eligible traders collectively predict; it is NOT a
 * calibrated probability of a market move and never a guaranteed forecast.
 *
 * Eligibility at snapshot time t for horizon H (no mixing of horizons):
 *   - the prediction's timeframe is exactly H;
 *   - published at or before t, still active at t (expires after t);
 *   - fresh: published within the last 75 % of H, so at least 25 % of its
 *     horizon remains (stale calls near expiry do not count);
 *   - one contribution per trader, asset and horizon: the most recently
 *     published eligible prediction (ties broken by id). Older ones stay in
 *     history but do not vote.
 *
 * Weights (performance-weighted mode; community mode gives everyone 1):
 *   tier(PolAlpha Score as of t): 90–100 → 3, 80–89 → 2, 60–79 → 1, < 60 → 0.5, provisional → 0.25
 *   × confidence n/(n + 10) (n = scored predictions as of t, floor 0.3)
 *   × relevance clamp(asset & timeframe accuracy / overall accuracy, 0.75, 1.25) when ≥ 5 samples
 *   then capped: one trader ≤ 5 % and one organization ≤ 15 % of the total weight.
 *
 * Targets: weighted median (primary), weighted mean winsorized at the Tukey
 * fences, bullish / bearish medians, 25th–75th percentile range.
 * Performance is always read "as of t" (perfOf(trader, t)): no future data.
 */
import type { Direction, LevelKey, Levels } from './validation.ts'

export type ConsensusHorizon = '1h' | '4h' | '24h' | '7d' | '30d' | '90d' | '1y'
export type TraderGroup = 'all' | 'top100' | 'top10pct' | 'top1pct' | 'human' | 'ai' | 'verified'
export type ConsensusMode = 'community' | 'weighted'
export type ConfidenceLevel = 'insufficient' | 'low' | 'moderate' | 'high' | 'very_high'

const H = 3600_000
export const CONSENSUS_METHOD = {
  version: 'consensus-v1.0',
  lockedAt: '2026-12-09T00:00:00Z',
  horizons: { '1h': H, '4h': 4 * H, '24h': 24 * H, '7d': 7 * 24 * H, '30d': 30 * 24 * H, '90d': 90 * 24 * H, '1y': 365 * 24 * H } as Record<ConsensusHorizon, number>,
  maxAgeFraction: 0.75,
  tiers: [
    { min: 90, weight: 3 },
    { min: 80, weight: 2 },
    { min: 60, weight: 1 },
    { min: 0, weight: 0.5 },
  ],
  provisionalWeight: 0.25,
  confidenceK: 10,
  minConfidenceFactor: 0.3,
  relevanceMinSamples: 5,
  relevanceRange: [0.75, 1.25] as const,
  maxTraderShare: 0.05,
  maxOrgShare: 0.15,
  minTraders: 5,
  minLevelContributors: 3,
  /** Consensus targets closer than this many σ of the horizon are trivial: excluded from the hit rate. */
  trivialTargetSigma: 0.25,
  winsorize: [0.05, 0.95] as const,
  distributionBinsPct: [-Infinity, -10, -5, -2, -1, 0, 1, 2, 5, 10, Infinity],
} as const

export const HORIZON_LABEL: Record<ConsensusHorizon, string> = { '1h': '1H', '4h': '4H', '24h': '24H', '7d': '7D', '30d': '30D', '90d': '90D', '1y': '1Y' }
export const HORIZON_LONG: Record<ConsensusHorizon, string> = { '1h': '1 hour', '4h': '4 hours', '24h': '24 hours', '7d': '7 days', '30d': '30 days', '90d': '90 days', '1y': '1 year' }
export const GROUP_LABEL: Record<TraderGroup, string> = { all: 'All Traders', top100: 'Top 100 Traders', top10pct: 'Top 10% Traders', top1pct: 'Top 1% Traders', human: 'Human Traders', ai: 'AI Traders', verified: 'Verified Traders' }

export interface Contribution {
  predictionId: string
  traderId: string
  kind: 'human' | 'ai'
  verified: boolean
  /** Owner of an AI agent or desk: contributions of one organization are capped together. */
  organization?: string | null
  asset: string
  horizon: ConsensusHorizon
  direction: Direction
  referencePrice: number
  targetPrice: number
  levels?: Levels
  publishedAt: number
  expiresAt: number
}

export interface TraderPerf {
  /** PolAlpha Score as of the snapshot time (0–100). */
  score: number
  provisional: boolean
  /** Global rank among non-provisional traders as of t (1 = best), null if unranked. */
  rank: number | null
  rankedTraders: number
  /** Number of scored predictions as of t. */
  samples: number
  overallAccuracy?: number | null
  assetAccuracy?: number | null
  assetSamples?: number
  horizonAccuracy?: number | null
  horizonSamples?: number
  /** Technical accuracy per level key (validated / tested), as of t. */
  levelAccuracy?: Partial<Record<LevelKey, number | null>>
  technicalScore?: number | null
}

export interface ConsensusLevel {
  key: LevelKey
  price: number
  distancePct: number
  contributors: number
  strength: 'weak' | 'moderate' | 'strong'
  /** Weighted historical validation rate of the contributing traders for this level (null if unknown). */
  validationRate: number | null
}

export interface ConsensusSnapshot {
  version: string
  asset: string
  horizon: ConsensusHorizon
  group: TraderGroup
  mode: ConsensusMode
  t: number
  referencePrice: number
  status: 'ok' | 'insufficient'
  traders: number
  eligiblePredictions: number
  bullishPct: number
  bearishPct: number
  target: { median: number; mean: number; bullMedian: number | null; bearMedian: number | null; p25: number; p75: number } | null
  expectedMovePct: number | null
  distribution: { label: string; fromPct: number; toPct: number; buy: number; sell: number }[]
  confidence: { level: ConfidenceLevel; value: number; factors: Record<string, number> }
  human: { traders: number; bullishPct: number | null }
  ai: { traders: number; bullishPct: number | null }
  levels: Record<LevelKey, ConsensusLevel | null>
  top: { traderId: string; share: number; direction: Direction; target: number }[]
}

const clamp = (x: number, lo: number, hi: number) => Math.max(lo, Math.min(hi, x))
const LEVEL_KEYS: LevelKey[] = ['r3', 'r2', 'r1', 's1', 's2', 's3']

/** Weighted quantile (q in [0, 1]) with linear interpolation on cumulative weight midpoints. */
export function weightedQuantile(values: number[], weights: number[], q: number): number {
  const pairs = values.map((v, i) => [v, weights[i]] as const).filter(([, w]) => w > 0).sort((a, b) => a[0] - b[0])
  if (!pairs.length) return NaN
  const total = pairs.reduce((s, [, w]) => s + w, 0)
  let acc = 0
  const pos = pairs.map(([v, w]) => {
    const mid = (acc + w / 2) / total
    acc += w
    return [mid, v] as const
  })
  if (q <= pos[0][0]) return pos[0][1]
  if (q >= pos[pos.length - 1][0]) return pos[pos.length - 1][1]
  for (let i = 1; i < pos.length; i++) {
    if (q <= pos[i][0]) {
      const [m0, v0] = pos[i - 1]
      const [m1, v1] = pos[i]
      return v0 + ((q - m0) / (m1 - m0 || 1)) * (v1 - v0)
    }
  }
  return pos[pos.length - 1][1]
}

export function isEligible(c: Contribution, t: number, horizon: ConsensusHorizon): boolean {
  const len = CONSENSUS_METHOD.horizons[horizon]
  return c.horizon === horizon && c.publishedAt <= t && c.expiresAt > t && t - c.publishedAt <= len * CONSENSUS_METHOD.maxAgeFraction
}

/** One contribution per trader: the most recently published eligible prediction (ties: smallest id). */
export function selectContributions(cs: Contribution[], t: number, horizon: ConsensusHorizon): Contribution[] {
  const best = new Map<string, Contribution>()
  for (const c of cs) {
    if (!isEligible(c, t, horizon)) continue
    const cur = best.get(c.traderId)
    if (!cur || c.publishedAt > cur.publishedAt || (c.publishedAt === cur.publishedAt && c.predictionId < cur.predictionId)) best.set(c.traderId, c)
  }
  return [...best.values()].sort((a, b) => (a.traderId < b.traderId ? -1 : 1))
}

export function inGroup(c: Contribution, p: TraderPerf, group: TraderGroup): boolean {
  switch (group) {
    case 'all': return true
    case 'human': return c.kind === 'human'
    case 'ai': return c.kind === 'ai'
    case 'verified': return c.verified
    case 'top100': return !p.provisional && p.rank != null && p.rank <= 100
    case 'top10pct': return !p.provisional && p.rank != null && p.rank <= Math.max(1, Math.ceil(p.rankedTraders * 0.1))
    case 'top1pct': return !p.provisional && p.rank != null && p.rank <= Math.max(1, Math.ceil(p.rankedTraders * 0.01))
  }
}

export function performanceWeight(p: TraderPerf): number {
  const M = CONSENSUS_METHOD
  const tier = p.provisional ? M.provisionalWeight : M.tiers.find((x) => p.score >= x.min)!.weight
  const conf = Math.max(M.minConfidenceFactor, p.samples / (p.samples + M.confidenceK))
  let rel = 1
  const base = p.overallAccuracy
  const parts: number[] = []
  if (base && p.assetAccuracy != null && (p.assetSamples ?? 0) >= M.relevanceMinSamples) parts.push(p.assetAccuracy / base)
  if (base && p.horizonAccuracy != null && (p.horizonSamples ?? 0) >= M.relevanceMinSamples) parts.push(p.horizonAccuracy / base)
  if (parts.length) rel = clamp(parts.reduce((a, b) => a + b, 0) / parts.length, M.relevanceRange[0], M.relevanceRange[1])
  return tier * conf * rel
}

/** Caps each trader's and each organization's share of the total weight (iterative water-filling). */
export function capWeights(items: { id: string; org: string | null; w: number }[], maxShare: number, maxOrgShare: number): Map<string, number> {
  const w = new Map(items.map((i) => [i.id, i.w]))
  for (let iter = 0; iter < 20; iter++) {
    const total = [...w.values()].reduce((a, b) => a + b, 0)
    if (total <= 0) break
    let changed = false
    // Individual cap (only meaningful when enough traders exist to fill the rest).
    if (items.length * maxShare >= 1) {
      for (const [id, v] of w) if (v > total * maxShare + 1e-12) { w.set(id, total * maxShare); changed = true }
    }
    const orgs = new Map<string, number>()
    for (const i of items) if (i.org) orgs.set(i.org, (orgs.get(i.org) ?? 0) + (w.get(i.id) ?? 0))
    const distinct = new Set(items.map((i) => i.org ?? `solo:${i.id}`)).size
    if (distinct * maxOrgShare >= 1) {
      for (const [org, sum] of orgs) {
        if (sum > total * maxOrgShare + 1e-12) {
          const f = (total * maxOrgShare) / sum
          for (const i of items) if (i.org === org) w.set(i.id, (w.get(i.id) ?? 0) * f)
          changed = true
        }
      }
    }
    if (!changed) break
  }
  return w
}

function confidenceOf(n: number, agreement: number, dispersion: number, freshness: number, quality: number, dataQuality: number) {
  if (n < CONSENSUS_METHOD.minTraders) return { level: 'insufficient' as const, value: 0, factors: { participation: 0, agreement, dispersion, freshness, performance: quality, data: dataQuality } }
  const participation = clamp(Math.log10(n) / Math.log10(500), 0, 1)
  const value = 0.3 * participation + 0.2 * agreement + 0.15 * (1 - dispersion) + 0.1 * freshness + 0.15 * quality + 0.1 * dataQuality
  const level: ConfidenceLevel = value >= 0.75 ? 'very_high' : value >= 0.55 ? 'high' : value >= 0.35 ? 'moderate' : 'low'
  return { level, value, factors: { participation, agreement, dispersion, freshness, performance: quality, data: dataQuality } }
}

export interface ConsensusInput {
  asset: string
  horizon: ConsensusHorizon
  group: TraderGroup
  mode: ConsensusMode
  t: number
  currentPrice: number
  annualVol: number
  contributions: Contribution[]
  /** Trader performance AS OF t. Must never look past t. */
  perfOf: (traderId: string, t: number) => TraderPerf
  /** 0–1: share of expected market data actually received recently (1 = complete). */
  dataQuality?: number
}

export function computeConsensus(input: ConsensusInput): ConsensusSnapshot {
  const M = CONSENSUS_METHOD
  const { t, horizon, group, mode, currentPrice } = input
  const eligibleAll = input.contributions.filter((c) => c.asset === input.asset && isEligible(c, t, horizon))
  const picked = selectContributions(eligibleAll, t, horizon)
  const withPerf = picked.map((c) => ({ c, p: input.perfOf(c.traderId, t) })).filter(({ c, p }) => inGroup(c, p, group))
  const raw = withPerf.map(({ c, p }) => ({ id: c.traderId, org: c.organization ?? null, w: mode === 'community' ? 1 : performanceWeight(p) }))
  const capped = mode === 'community' ? new Map(raw.map((r) => [r.id, r.w])) : capWeights(raw, M.maxTraderShare, M.maxOrgShare)
  const rows = withPerf.map(({ c, p }) => ({ c, p, w: capped.get(c.traderId) ?? 0 }))
  const totalW = rows.reduce((s, r) => s + r.w, 0)
  const n = rows.length

  const emptyLevels = Object.fromEntries(LEVEL_KEYS.map((k) => [k, null])) as Record<LevelKey, ConsensusLevel | null>
  const base: ConsensusSnapshot = {
    version: M.version, asset: input.asset, horizon, group, mode, t, referencePrice: currentPrice, status: 'insufficient',
    traders: n, eligiblePredictions: eligibleAll.length, bullishPct: 0, bearishPct: 0, target: null, expectedMovePct: null,
    distribution: [], confidence: confidenceOf(n, 0, 1, 0, 0, input.dataQuality ?? 1), human: { traders: 0, bullishPct: null }, ai: { traders: 0, bullishPct: null },
    levels: emptyLevels, top: [],
  }
  if (n < M.minTraders || totalW <= 0) return base

  const bullW = rows.filter((r) => r.c.direction === 'BUY').reduce((s, r) => s + r.w, 0)
  const bullishPct = bullW / totalW
  // Targets as relative moves from each prediction's own reference, applied to the current price.
  const rel = rows.map((r) => r.c.targetPrice / r.c.referencePrice - 1)
  const ws = rows.map((r) => r.w)
  // Outlier-resistant mean: winsorized at the Tukey fences of the weighted quartiles.
  const q1 = weightedQuantile(rel, ws, 0.25)
  const q3 = weightedQuantile(rel, ws, 0.75)
  const lo = Math.max(weightedQuantile(rel, ws, M.winsorize[0]), q1 - 1.5 * (q3 - q1))
  const hi = Math.min(weightedQuantile(rel, ws, M.winsorize[1]), q3 + 1.5 * (q3 - q1))
  const wins = rel.map((x) => clamp(x, lo, hi))
  const medianRel = weightedQuantile(rel, ws, 0.5)
  const meanRel = wins.reduce((s, x, i) => s + x * ws[i], 0) / totalW
  const side = (d: Direction) => {
    const idx = rows.map((r, i) => (r.c.direction === d ? i : -1)).filter((i) => i >= 0)
    return idx.length ? weightedQuantile(idx.map((i) => rel[i]), idx.map((i) => ws[i]), 0.5) : null
  }
  const toPrice = (r: number) => currentPrice * (1 + r)
  const bull = side('BUY')
  const bear = side('SELL')
  const target = {
    median: toPrice(medianRel),
    mean: toPrice(meanRel),
    bullMedian: bull == null ? null : toPrice(bull),
    bearMedian: bear == null ? null : toPrice(bear),
    p25: toPrice(weightedQuantile(rel, ws, 0.25)),
    p75: toPrice(weightedQuantile(rel, ws, 0.75)),
  }

  const bins = M.distributionBinsPct
  const distribution = bins.slice(0, -1).map((from, i) => {
    const to = bins[i + 1]
    const inBin = rows.filter((_, j) => rel[j] * 100 >= from && rel[j] * 100 < to)
    const label = from === -Infinity ? `< ${to} %` : to === Infinity ? `> +${from} %` : `${from > 0 ? '+' : ''}${from} to ${to > 0 ? '+' : ''}${to} %`
    return { label, fromPct: from, toPct: to, buy: inBin.filter((r) => r.c.direction === 'BUY').reduce((s, r) => s + r.w, 0) / totalW, sell: inBin.filter((r) => r.c.direction === 'SELL').reduce((s, r) => s + r.w, 0) / totalW }
  })

  const groupPct = (k: 'human' | 'ai') => {
    const xs = rows.filter((r) => r.c.kind === k)
    const w = xs.reduce((s, r) => s + r.w, 0)
    return { traders: xs.length, bullishPct: w > 0 ? xs.filter((r) => r.c.direction === 'BUY').reduce((s, r) => s + r.w, 0) / w : null }
  }

  // Consensus technical levels from Pro contributions (relative distance, weighted median per key).
  const levels = { ...emptyLevels }
  for (const key of LEVEL_KEYS) {
    const xs = rows.filter((r) => r.c.levels?.[key] != null)
    if (xs.length < M.minLevelContributors) continue
    const acc = (r: (typeof rows)[number]) => r.p.levelAccuracy?.[key]
    const lw = xs.map((r) => r.w * (acc(r) != null ? 0.5 + (acc(r) as number) : 1))
    const d = xs.map((r) => (r.c.levels![key] as number) / r.c.referencePrice - 1)
    const med = weightedQuantile(d, lw, 0.5)
    const iqr = weightedQuantile(d, lw, 0.75) - weightedQuantile(d, lw, 0.25)
    const sigmaH = input.annualVol * Math.sqrt(M.horizons[horizon] / (365 * 24 * H))
    const tight = sigmaH > 0 ? iqr / sigmaH : 1
    const share = xs.reduce((s, r) => s + r.w, 0) / totalW
    const strength: ConsensusLevel['strength'] = xs.length >= 10 && tight < 0.5 && share > 0.2 ? 'strong' : xs.length >= 5 && tight < 1 ? 'moderate' : 'weak'
    const known = xs.filter((r) => acc(r) != null)
    const kw = known.reduce((s, r) => s + r.w, 0)
    levels[key] = {
      key,
      price: toPrice(med),
      distancePct: med,
      contributors: xs.length,
      strength,
      validationRate: kw > 0 ? known.reduce((s, r) => s + r.w * (acc(r) as number), 0) / kw : null,
    }
  }
  // Strict ordering R3 > R2 > R1 > price > S1 > S2 > S3: a level that breaks it is dropped (never invented).
  let ceiling = Infinity
  for (const k of ['r3', 'r2', 'r1'] as LevelKey[]) {
    const l = levels[k]
    if (!l) continue
    if (!(l.price < ceiling && l.price > currentPrice)) levels[k] = null
    else ceiling = l.price
  }
  let floor = -Infinity
  for (const k of ['s3', 's2', 's1'] as LevelKey[]) {
    const l = levels[k]
    if (!l) continue
    if (!(l.price > floor && l.price < currentPrice)) levels[k] = null
    else floor = l.price
  }

  const agreement = Math.abs(bullishPct - 0.5) * 2
  const sigmaH = input.annualVol * Math.sqrt(M.horizons[horizon] / (365 * 24 * H))
  const dispersion = clamp((weightedQuantile(rel, ws, 0.75) - weightedQuantile(rel, ws, 0.25)) / (2 * sigmaH || 1), 0, 1)
  const freshness = rows.reduce((s, r) => s + r.w * (1 - (t - r.c.publishedAt) / (M.horizons[horizon] * M.maxAgeFraction)), 0) / totalW
  const quality = rows.reduce((s, r) => s + r.w * (r.p.provisional ? 0.2 : clamp(r.p.score / 100, 0, 1)), 0) / totalW

  return {
    ...base,
    status: 'ok',
    bullishPct,
    bearishPct: 1 - bullishPct,
    target,
    expectedMovePct: medianRel,
    distribution,
    confidence: confidenceOf(n, agreement, dispersion, clamp(freshness, 0, 1), quality, input.dataQuality ?? 1),
    human: groupPct('human'),
    ai: groupPct('ai'),
    levels,
    top: rows
      .slice()
      .sort((a, b) => b.w - a.w || (a.c.traderId < b.c.traderId ? -1 : 1))
      .slice(0, 10)
      .map((r) => ({ traderId: r.c.traderId, share: r.w / totalW, direction: r.c.direction, target: toPrice(rel[rows.indexOf(r)]) })),
  }
}

/* ------------------------------------------------------------------ */
/* Outcome of a consensus snapshot (track record)                      */
/* ------------------------------------------------------------------ */
export interface ConsensusOutcome {
  /** null when sentiment is exactly 50 / 50 (no call). */
  directionCorrect: boolean | null
  /** null when the consensus target is within normal noise (too close to the price to be a real call). */
  targetHit: boolean | null
  /** Best progress toward the consensus target, 0–1 (null when the target is trivial). */
  maxProgress: number | null
  finalPrice: number
  /** |target − final| / final. */
  forecastError: number
}

/**
 * Evaluates a snapshot once its horizon has passed, on prices strictly after t and up to t + H.
 * A consensus target closer than 0.25 σ of the horizon is trivial: its "hit" is not counted.
 */
export function evaluateSnapshot(s: ConsensusSnapshot, path: { t: number; p: number }[], annualVol = 0): ConsensusOutcome | null {
  if (s.status !== 'ok' || !s.target || !path.length) return null
  const end = s.t + CONSENSUS_METHOD.horizons[s.horizon]
  const pts = path.filter((x) => x.t > s.t && x.t <= end)
  if (!pts.length) return null
  const ref = s.referencePrice
  const tgt = s.target.median
  const final = pts[pts.length - 1].p
  const dist = tgt - ref
  let best = 0
  let hit = false
  for (const x of pts) {
    const prog = dist !== 0 ? (x.p - ref) / dist : 0
    best = Math.max(best, prog)
    if (prog >= 1) hit = true
  }
  const call = s.bullishPct === 0.5 ? null : s.bullishPct > 0.5 ? 1 : -1
  const sigmaH = annualVol * Math.sqrt(CONSENSUS_METHOD.horizons[s.horizon] / (365 * 24 * H))
  const trivial = Math.abs(dist) / ref < CONSENSUS_METHOD.trivialTargetSigma * sigmaH
  return {
    directionCorrect: call == null ? null : Math.sign(final - ref) === call,
    targetHit: trivial ? null : hit,
    maxProgress: trivial ? null : clamp(best, 0, 1),
    finalPrice: final,
    forecastError: Math.abs(tgt - final) / final,
  }
}
