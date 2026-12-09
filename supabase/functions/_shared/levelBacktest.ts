/**
 * Backtest of the level methodology: places RANDOM supports and resistances
 * (no skill at all) on historical data and measures how often they would be
 * validated. A sound methodology must give random levels a low success rate,
 * well below what a skilled analyst can reach, and a low Technical Score.
 * A methodology version is only activated for official rankings once its
 * backtest passes (see evaluation_methodologies in the database).
 */
import { barsFromPoints, evaluateLevels, LEVEL_METHOD } from './levelEngine.ts'
import { computeTechnicalScore, TECH_METHOD, type TechItem } from './technicalScore.ts'
import type { Levels } from './validation.ts'

export interface BacktestResult {
  levelMethod: string
  techMethod: string
  samples: number
  tested: number
  validated: number
  broken: number
  /** validated / (validated + broken) for random levels. */
  baselineAccuracy: number
  /** Technical Score of a "random analyst" built from these samples. */
  randomScore: number
  passed: boolean
}

/** Deterministic PRNG so the backtest is reproducible. */
function rng(seed: number) {
  let a = seed >>> 0
  return () => {
    a = (a + 0x6d2b79f5) >>> 0
    let t = a
    t = Math.imul(t ^ (t >>> 15), t | 1)
    t ^= t + Math.imul(t ^ (t >>> 7), t | 61)
    return ((t ^ (t >>> 14)) >>> 0) / 4294967296
  }
}

export const BACKTEST_LIMITS = { maxBaselineAccuracy: 0.5, maxRandomScore: 35 } as const

export function backtestLevels(series: { t: number; p: number }[], annualVol: number, opts: { samples?: number; seed?: number; horizonMs?: number } = {}): BacktestResult {
  const samples = opts.samples ?? 300
  const horizon = opts.horizonMs ?? 7 * 24 * 3600 * 1000
  const barMs = series.length > 1 ? series[1].t - series[0].t : 3600_000
  const bars = barsFromPoints(series)
  const r = rng(opts.seed ?? 7)
  const sigmaH = annualVol * Math.sqrt(horizon / (365 * 24 * 3600 * 1000))
  const span = series[series.length - 1].t - series[0].t - horizon
  const items: TechItem[] = []
  for (let i = 0; i < samples; i++) {
    const start = series[0].t + Math.floor((r() * span) / barMs) * barMs
    const idx = Math.round((start - series[0].t) / barMs)
    const ref = series[idx].p
    const step = sigmaH * (0.2 + r() * 0.6)
    const levels: Levels = {}
    for (const n of [1, 2, 3]) {
      levels[`r${n}` as 'r1'] = ref * (1 + step * n)
      levels[`s${n}` as 's1'] = ref * (1 - step * n)
    }
    const evals = evaluateLevels({ direction: r() < 0.5 ? 'BUY' : 'SELL', referencePrice: ref, levels, publishedAt: start, expiresAt: start + horizon }, bars, { annualVol, barMs, now: start + horizon })
    items.push({ predictionId: `bt-${i}`, traderId: 'random', market: 'X', publishedAt: start, expiresAt: start + horizon, resolved: true, levels: evals })
  }
  const all = items.flatMap((i) => i.levels)
  const validated = all.filter((l) => l.status === 'validated').length
  const broken = all.filter((l) => l.status === 'broken').length
  const baselineAccuracy = validated + broken ? validated / (validated + broken) : 0
  const randomScore = computeTechnicalScore(items).score
  return {
    levelMethod: LEVEL_METHOD.version,
    techMethod: TECH_METHOD.version,
    samples,
    tested: all.filter((l) => l.touches > 0).length,
    validated,
    broken,
    baselineAccuracy,
    randomScore,
    passed: baselineAccuracy <= BACKTEST_LIMITS.maxBaselineAccuracy && randomScore <= BACKTEST_LIMITS.maxRandomScore,
  }
}
