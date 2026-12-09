/**
 * App adapter for PolAlpha Consensus: gathers contributions (platform traders +
 * simulated community), provides trader performance AS OF each snapshot time,
 * caches snapshots, builds history and the consensus track record.
 * In production the same engine runs server-side on stored predictions and
 * trader performance snapshots (see supabase/functions/consensus-snapshots).
 */
import {
  CONSENSUS_METHOD,
  computeConsensus,
  evaluateSnapshot,
  type Contribution,
  type ConsensusHorizon,
  type ConsensusMode,
  type ConsensusOutcome,
  type ConsensusSnapshot,
  type TraderGroup,
  type TraderPerf,
} from '../../supabase/functions/_shared/consensus'
import { computeTechnicalScore } from '../../supabase/functions/_shared/technicalScore'
import type { LevelKey } from '../../supabase/functions/_shared/validation'
import { communityContributions, communityScoreAsOf, getCommunity, getCommunityTrader } from '../data/community'
import { getMarket, MARKETS } from '../data/markets'
import { getSeedPredictions } from '../data/predictions'
import { DAY, getLivePrice, getSeries, HOUR, MOCK_NOW } from '../data/prices'
import { getTrader, TRADERS } from '../data/traders'
import type { Prediction } from '../types'
import { evaluate, evaluateLevelsOf } from './evaluations'
import { computeScore } from './score'

export const CONSENSUS_HORIZONS: ConsensusHorizon[] = ['1h', '4h', '24h', '7d', '30d', '90d', '1y']
export const TRADER_GROUPS: TraderGroup[] = ['all', 'top100', 'top10pct', 'top1pct', 'human', 'ai', 'verified']

/* ---------------- contributions ---------------- */
let platformCache: { len: number; byKey: Map<string, Contribution[]> } | null = null
function platformContributions(preds: Prediction[], asset: string, h: ConsensusHorizon): Contribution[] {
  if (!platformCache || platformCache.len !== preds.length) {
    const byKey = new Map<string, Contribution[]>()
    for (const p of preds) {
      if (p.timeframe === 'custom') continue
      const t = getTrader(p.authorId)
      const c: Contribution = {
        predictionId: p.id,
        traderId: p.authorId,
        kind: t?.kind ?? 'human',
        verified: !!t?.verified,
        organization: null,
        asset: p.marketSymbol,
        horizon: p.timeframe as ConsensusHorizon,
        direction: p.direction,
        referencePrice: p.referencePrice,
        targetPrice: p.targetPrice,
        levels: p.mode === 'pro' ? p.levels : undefined,
        publishedAt: Date.parse(p.publishedAt),
        expiresAt: Date.parse(p.expiresAt),
      }
      const k = `${c.asset}|${c.horizon}`
      byKey.set(k, [...(byKey.get(k) ?? []), c])
    }
    platformCache = { len: preds.length, byKey }
  }
  return platformCache.byKey.get(`${asset}|${h}`) ?? []
}

/* ---------------- performance as of t ---------------- */
const dayOf = (t: number) => Math.floor(t / DAY)
const mainPerfCache = new Map<string, { score: number; provisional: boolean; samples: number; accuracy: number | null; levelAccuracy: Partial<Record<LevelKey, number | null>>; technical: number | null }>()

function mainPerf(traderId: string, day: number) {
  const key = `${traderId}|${day}`
  const hit = mainPerfCache.get(key)
  if (hit) return hit
  const end = (day + 1) * DAY
  const preds = getSeedPredictions().filter((p) => p.authorId === traderId && Date.parse(p.expiresAt) <= end)
  const items = preds.map((p) => ({ prediction: p, evaluation: evaluate(p), market: getMarket(p.marketSymbol) }))
  const b = computeScore(items)
  const tech = computeTechnicalScore(preds.map((p) => ({ predictionId: p.id, traderId, market: p.marketSymbol, publishedAt: Date.parse(p.publishedAt), expiresAt: Date.parse(p.expiresAt), resolved: true, levels: evaluateLevelsOf(p) })))
  const out = {
    score: b.score,
    provisional: b.provisional,
    samples: b.scored,
    accuracy: b.resolved ? b.directionRate : null,
    levelAccuracy: Object.fromEntries(tech.perLevel.map((l) => [l.key, l.validated + l.broken >= 3 ? l.accuracy : null])),
    technical: tech.eligibleTests ? tech.score : null,
  }
  mainPerfCache.set(key, out)
  return out
}

const rankCache = new Map<number, { ranks: Map<string, number>; total: number }>()
function ranksOn(day: number) {
  const hit = rankCache.get(day)
  if (hit) return hit
  const t = (day + 1) * DAY
  const rows: { id: string; score: number }[] = []
  for (const tr of TRADERS) {
    const p = mainPerf(tr.id, day)
    if (!p.provisional) rows.push({ id: tr.id, score: p.score })
  }
  for (const tr of getCommunity()) {
    const p = communityScoreAsOf(tr, t)
    if (!p.provisional) rows.push({ id: tr.id, score: p.score })
  }
  rows.sort((a, b) => b.score - a.score || (a.id < b.id ? -1 : 1))
  const out = { ranks: new Map(rows.map((r, i) => [r.id, i + 1])), total: rows.length }
  rankCache.set(day, out)
  return out
}

/** Trader performance as of t (daily granularity, never later than t's day). */
export function perfAsOf(traderId: string, t: number): TraderPerf {
  const day = dayOf(t) - 1 // last fully closed day before t: no look-ahead
  const { ranks, total } = ranksOn(day)
  const c = getCommunityTrader(traderId)
  if (c) {
    const p = communityScoreAsOf(c, (day + 1) * DAY)
    const lvl = p.samples >= 20 ? Math.max(0.05, Math.min(0.85, c.skill - 0.22 + c.assetBias)) : null
    return {
      score: p.score, provisional: p.provisional, rank: ranks.get(traderId) ?? null, rankedTraders: total, samples: p.samples,
      overallAccuracy: p.accuracy, assetAccuracy: p.accuracy + c.assetBias, assetSamples: Math.floor(p.samples / 6),
      levelAccuracy: lvl == null ? {} : { r1: lvl, r2: lvl * 0.9, r3: lvl * 0.8, s1: lvl, s2: lvl * 0.9, s3: lvl * 0.8 },
      technicalScore: lvl == null ? null : Math.round(lvl * 70),
    }
  }
  const p = mainPerf(traderId, day)
  return { score: p.score, provisional: p.provisional, rank: ranks.get(traderId) ?? null, rankedTraders: total, samples: p.samples, overallAccuracy: p.accuracy, levelAccuracy: p.levelAccuracy, technicalScore: p.technical }
}

/** Everyone ranked today: used for "Top 100 / Top 1 %" labels in the UI. */
export function currentRanks() {
  return ranksOn(dayOf(MOCK_NOW) - 1)
}

/* ---------------- snapshots ---------------- */
export interface SnapshotQuery {
  asset: string
  horizon: ConsensusHorizon
  group: TraderGroup
  mode: ConsensusMode
  t?: number
}
const snapCache = new Map<string, ConsensusSnapshot>()

export function snapshot(q: SnapshotQuery, preds: Prediction[] = getSeedPredictions()): ConsensusSnapshot {
  const t = q.t ?? MOCK_NOW
  const live = q.t == null
  const key = `${q.asset}|${q.horizon}|${q.group}|${q.mode}|${t}|${preds.length}`
  const hit = snapCache.get(key)
  if (hit) return hit
  const m = getMarket(q.asset)
  const s = computeConsensus({
    asset: q.asset,
    horizon: q.horizon,
    group: q.group,
    mode: q.mode,
    t,
    currentPrice: live ? getLivePrice(q.asset) : priceAtSeries(q.asset, t),
    annualVol: m.annualVol,
    contributions: [...communityContributions(q.asset, q.horizon, t), ...platformContributions(preds, q.asset, q.horizon)],
    perfOf: perfAsOf,
    dataQuality: 1,
  })
  snapCache.set(key, s)
  return s
}

function priceAtSeries(symbol: string, t: number) {
  const s = getSeries(symbol)
  const i = Math.min(s.length - 1, Math.max(0, Math.floor((t - s[0].t) / HOUR)))
  return s[i].p
}

/** Stored-snapshot history: one snapshot per step, oldest first (never recomputed with later data). */
export function history(q: Omit<SnapshotQuery, 't'>, points: number, stepMs: number): ConsensusSnapshot[] {
  const end = Math.floor(MOCK_NOW / stepMs) * stepMs
  const out: ConsensusSnapshot[] = []
  for (let i = points - 1; i >= 1; i--) out.push(snapshot({ ...q, t: end - i * stepMs }))
  out.push(snapshot(q))
  return out
}

export function historyStep(h: ConsensusHorizon) {
  return h === '1h' ? HOUR : h === '4h' ? 4 * HOUR : DAY
}

/** Changes vs earlier stored snapshots (e.g. yesterday, 7 days ago). */
export function sentimentChanges(q: Omit<SnapshotQuery, 't'>) {
  const now = snapshot(q)
  const at = (ms: number) => snapshot({ ...q, t: Math.floor((MOCK_NOW - ms) / HOUR) * HOUR })
  return { now, yesterday: at(DAY), weekAgo: at(7 * DAY) }
}

/* ---------------- track record ---------------- */
export interface TrackRow {
  key: string
  label: string
  snapshots: number
  directionAccuracy: number | null
  targetHitRate: number | null
  avgProgress: number | null
  avgForecastError: number | null
}

function summarize(key: string, label: string, xs: ConsensusOutcome[]): TrackRow {
  const dir = xs.filter((x) => x.directionCorrect != null)
  const tg = xs.filter((x) => x.targetHit != null)
  const avg = (ys: ConsensusOutcome[], f: (x: ConsensusOutcome) => number) => (ys.length ? ys.reduce((s, x) => s + f(x), 0) / ys.length : null)
  return {
    key,
    label,
    snapshots: xs.length,
    directionAccuracy: dir.length ? dir.filter((x) => x.directionCorrect).length / dir.length : null,
    targetHitRate: avg(tg, (x) => (x.targetHit ? 1 : 0)),
    avgProgress: avg(tg, (x) => x.maxProgress ?? 0),
    avgForecastError: avg(xs, (x) => x.forecastError),
  }
}

/**
 * Non-overlapping sampling: for horizon H, one snapshot every H per asset, so a
 * single market move is never counted twice. Only snapshots whose horizon has
 * fully elapsed are evaluated.
 */
export function sampleTimes(h: ConsensusHorizon, maxSamples: number): number[] {
  const H = CONSENSUS_METHOD.horizons[h]
  const series = getSeries('BTC')
  const earliest = series[0].t + H
  const out: number[] = []
  for (let k = 1; out.length < maxSamples; k++) {
    const t = Math.floor((MOCK_NOW - k * H) / HOUR) * HOUR
    if (t < earliest || t < MOCK_NOW - 180 * DAY) break
    out.push(t)
  }
  return out
}

export interface TrackRecord {
  horizon: ConsensusHorizon
  byGroup: TrackRow[]
  byMode: TrackRow[]
  byAsset: TrackRow[]
  byStrength: TrackRow[]
  sampleTimes: number
}

const trackCache = new Map<string, TrackRecord>()
export function trackRecord(h: ConsensusHorizon, maxSamples = 24): TrackRecord {
  const key = `${h}|${maxSamples}`
  const hit = trackCache.get(key)
  if (hit) return hit
  const times = sampleTimes(h, maxSamples)
  const run = (group: TraderGroup, mode: ConsensusMode, assets = MARKETS.map((m) => m.symbol)) => {
    const out: { asset: string; s: ConsensusSnapshot; o: ConsensusOutcome }[] = []
    for (const asset of assets) {
      const path = getSeries(asset)
      const vol = getMarket(asset).annualVol
      for (const t of times) {
        const s = snapshot({ asset, horizon: h, group, mode, t })
        const o = evaluateSnapshot(s, path, vol)
        if (o) out.push({ asset, s, o })
      }
    }
    return out
  }
  const groups: TraderGroup[] = ['all', 'top100', 'top10pct', 'human', 'ai']
  const byGroup = groups.map((g) => summarize(g, g, run(g, 'weighted').map((x) => x.o)))
  const weighted = run('all', 'weighted')
  const community = run('all', 'community')
  const byMode = [summarize('weighted', 'Performance-weighted', weighted.map((x) => x.o)), summarize('community', 'Equal-weighted (community)', community.map((x) => x.o))]
  const byAsset = MARKETS.map((m) => summarize(m.symbol, m.name, weighted.filter((x) => x.asset === m.symbol).map((x) => x.o))).filter((r) => r.snapshots > 0)
  const strength = (s: ConsensusSnapshot) => Math.abs(s.bullishPct - 0.5) * 2
  const byStrength = [
    { key: 'weak', label: 'Split (50–60 %)', f: (x: number) => x < 0.2 },
    { key: 'moderate', label: 'Leaning (60–70 %)', f: (x: number) => x >= 0.2 && x < 0.4 },
    { key: 'strong', label: 'Strong (70 %+)', f: (x: number) => x >= 0.4 },
  ].map((b) => summarize(b.key, b.label, weighted.filter((x) => b.f(strength(x.s))).map((x) => x.o)))
  const rec = { horizon: h, byGroup, byMode, byAsset, byStrength, sampleTimes: times.length }
  trackCache.set(key, rec)
  return rec
}
