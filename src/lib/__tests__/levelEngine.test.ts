import { describe, expect, it } from 'vitest'
import { evaluateLevels, thresholds, type Bar, type LevelEvaluation } from '../../../supabase/functions/_shared/levelEngine'
import { computeTechnicalScore, type TechItem } from '../../../supabase/functions/_shared/technicalScore'
import { backtestLevels } from '../../../supabase/functions/_shared/levelBacktest'
import type { Levels } from '../../../supabase/functions/_shared/validation'
import { getSeries } from '../../data/prices'
import { getMarket } from '../../data/markets'

const H = 3600_000
const T0 = Date.UTC(2026, 0, 5)
const VOL = 0.5
const HORIZON = 7 * 24 * H
// With these settings: tol ≈ 0.27 %, react ≈ 2.2 %, break close ≈ 0.53 % beyond the level.
const th = thresholds(VOL, H, HORIZON)

/** Hourly bars from [high, low, close] triples, starting one hour after publication. */
function bars(rows: [number, number, number][], opts: { start?: number; skip?: number[] } = {}): Bar[] {
  const out: Bar[] = []
  let prev = 100
  rows.forEach(([h, l, c], i) => {
    if (opts.skip?.includes(i)) return
    out.push({ t: (opts.start ?? T0) + (i + 1) * H, o: prev, h, l, c })
    prev = c
  })
  return out
}
const flat = (n: number, p = 100): [number, number, number][] => Array.from({ length: n }, () => [p + 0.1, p - 0.1, p])

function run(levels: Levels, b: Bar[], now = T0 + HORIZON + H) {
  return evaluateLevels({ direction: 'BUY', referencePrice: 100, levels, publishedAt: T0, expiresAt: T0 + HORIZON }, b, { annualVol: VOL, barMs: H, now })
}
const one = (levels: Levels, b: Bar[], now?: number) => run(levels, b, now)[0]

describe('level engine (levels-v1.0)', () => {
  it('thresholds are volatility-adjusted and locked', () => {
    expect(th.tol).toBeCloseTo(0.00267, 4)
    expect(th.confirmBars).toBe(17)
    expect(th.react).toBeGreaterThan(th.brk)
    expect(thresholds(VOL * 2, H, HORIZON).tol).toBeGreaterThan(th.tol)
  })

  it('validates a resistance after a confirmed rejection', () => {
    const b = bars([...flat(5), [104.9, 103, 104], [104.5, 102.5, 102.6], ...flat(160, 101)])
    const r = one({ r1: 105 }, b)
    expect(r.status).toBe('validated')
    expect(r.touches).toBe(1)
    expect(r.firstTouchAt).toBe(T0 + 6 * H)
    expect(r.reactionAt).toBe(T0 + 7 * H)
    expect(r.maxReactionPct).toBeGreaterThan(th.react)
    expect(r.wasBroken).toBe(false)
    expect(r.precision).toBeGreaterThan(0.9)
  })

  it('validates a support after a confirmed bounce', () => {
    const b = bars([...flat(3), [96, 95.1, 95.5], [97.8, 95.6, 97.7], ...flat(160, 98)])
    const r = one({ s1: 95 }, b)
    expect(r.side).toBe('support')
    expect(r.status).toBe('validated')
    expect(r.reactionAt).toBe(T0 + 5 * H)
  })

  it('a simple touch is not a success', () => {
    const b = bars([...flat(3), [105, 104, 104.8], ...flat(4, 104.6)])
    const active = one({ r1: 105 }, b, T0 + 10 * H)
    expect(active.status).toBe('touched')
    const expired = one({ r1: 105 }, bars([...flat(3), [105, 104, 104.8], ...flat(170, 104.6)]))
    expect(expired.status).toBe('unresolved')
  })

  it('marks a level broken when price closes beyond it first', () => {
    const b = bars([...flat(3), [105.2, 104, 105.1], [106.5, 105, 106.2], ...flat(160, 106)])
    const r = one({ r1: 105 }, b)
    expect(r.status).toBe('broken')
    expect(r.brokenAt).toBe(T0 + 5 * H)
    expect(r.wasBroken).toBe(true)
  })

  it('keeps a validated level validated but records a later break', () => {
    const b = bars([...flat(3), [105, 103, 104], [104, 102, 102.2], ...flat(5, 103), [106.5, 104, 106.3], ...flat(160, 106)])
    const r = one({ r1: 105 }, b)
    expect(r.status).toBe('validated')
    expect(r.wasBroken).toBe(true)
  })

  it('untested levels stay pending, then untested at expiry (never a success or a failure)', () => {
    expect(one({ r3: 130 }, bars(flat(10)), T0 + 11 * H).status).toBe('pending')
    expect(one({ r3: 130 }, bars(flat(170))).status).toBe('untested')
  })

  it('treats ambiguous bars conservatively (bounce and break in the same bar)', () => {
    const b = bars([...flat(3), [105, 104, 104.5], [106, 102, 105.9], ...flat(170, 104)])
    const r = one({ r1: 105 }, b)
    expect(r.ambiguous).toBe(true)
    expect(r.status).not.toBe('validated')
  })

  it('does not validate across a data gap', () => {
    const rows: [number, number, number][] = [...flat(3), [105, 104, 104.5], ...flat(5, 104.4), [104, 101, 101.5], ...flat(160, 101)]
    const r = one({ r1: 105 }, bars(rows, { skip: [5, 6, 7, 8] }))
    expect(r.dataGap).toBe(true)
    expect(r.status).toBe('unresolved')
  })

  it('returns unresolved, not untested, when market data is missing', () => {
    expect(one({ r3: 130 }, bars(flat(20))).status).toBe('unresolved')
  })

  it('ignores price action before publication and after expiry', () => {
    const before = bars([[105, 101, 101]], { start: T0 - 3 * H })
    const after = bars([[105, 101, 101], [104, 100, 100]], { start: T0 + HORIZON + 2 * H })
    const r = one({ r1: 105 }, [...before, ...bars(flat(168)).slice(0, 167), ...after], T0 + HORIZON + 10 * H)
    expect(r.touches).toBe(0)
    expect(r.status).toBe('untested')
  })

  it('never reads the reaction from the touching bar itself', () => {
    const b = bars([...flat(3), [105, 102, 104.5], ...flat(170, 104.6)])
    expect(one({ r1: 105 }, b).status).not.toBe('validated')
  })
})

/* ------------------------------------------------------------------ */
/* Technical Score                                                     */
/* ------------------------------------------------------------------ */
function lev(partial: Partial<LevelEvaluation> & Pick<LevelEvaluation, 'key' | 'status'>): LevelEvaluation {
  const side = partial.key.startsWith('r') ? 'resistance' : 'support'
  const tested = partial.status === 'validated' || partial.status === 'broken' || partial.status === 'touched' || partial.status === 'unresolved'
  return {
    side, price: 100, firstTouchAt: tested ? 1 : null, touches: tested ? 1 : 0, reactionAt: null, maxReactionPct: partial.status === 'validated' ? 0.05 : 0,
    wasBroken: partial.status === 'broken', brokenAt: null, inconclusiveTests: 0, ambiguous: false, dataGap: false,
    precision: partial.status === 'validated' ? 0.8 : null, distanceZ: 0.8, tolerance: 0.003, reactionThreshold: 0.02, breakThreshold: 0.006,
    confirmBars: 17, methodVersion: 'levels-v1.0', ...partial,
  } as LevelEvaluation
}
let seq = 0
function item(levels: LevelEvaluation[], opts: Partial<TechItem> = {}): TechItem {
  const i = seq++
  const publishedAt = Date.UTC(2026, i % 12, 1 + (i % 25))
  return { predictionId: `p${i}`, traderId: 'x', market: `M${i}`, publishedAt, expiresAt: publishedAt + 7 * 24 * H, resolved: true, levels, ...opts }
}
const genuine = (n: number, rate: number) =>
  Array.from({ length: n }, (_, i) => item(['r1', 'r2', 's1', 's2'].map((k, j) => lev({ key: k as 'r1', status: (i * 4 + j) % 10 < rate * 10 ? 'validated' : 'broken', price: 100 + j }))))

describe('Technical Score (tech-v1.0)', () => {
  it('computes support, resistance and per-level accuracy from eligible tests only', () => {
    const s = computeTechnicalScore([item([lev({ key: 'r1', status: 'validated' }), lev({ key: 's1', status: 'broken' }), lev({ key: 'r2', status: 'untested' }), lev({ key: 's2', status: 'unresolved' })])])
    expect(s.resistanceAccuracy).toBe(1)
    expect(s.supportAccuracy).toBe(0)
    expect(s.perLevel.find((l) => l.key === 'r2')!.accuracy).toBeNull()
    expect(s.untested).toBe(1)
    expect(s.unresolved).toBe(1)
    expect(s.eligibleTests).toBe(2)
  })

  it('requires a sufficient sample before the score is official', () => {
    expect(computeTechnicalScore(genuine(3, 0.8)).official).toBe(false)
    expect(computeTechnicalScore(genuine(8, 0.8)).official).toBe(true)
  })

  it('ranks a skilled analyst above a poor one', () => {
    expect(computeTechnicalScore(genuine(20, 0.8)).score).toBeGreaterThan(computeTechnicalScore(genuine(20, 0.3)).score + 15)
  })

  it('unrealistic levels that are never reached cannot raise the score', () => {
    const honest = genuine(10, 0.6)
    const padded = honest.map((it) => ({ ...it, levels: [...it.levels, lev({ key: 'r3', status: 'untested' }), lev({ key: 's3', status: 'untested' })] }))
    const a = computeTechnicalScore(honest)
    const b = computeTechnicalScore(padded)
    expect(b.score).toBeLessThan(a.score)
    expect(b.coverage).toBeLessThan(a.coverage)
    // Only far levels, never tested: no eligible test, score 0, never official.
    const farOnly = computeTechnicalScore(Array.from({ length: 30 }, () => item([lev({ key: 'r3', status: 'untested', distanceZ: 4 })])))
    expect(farOnly.score).toBe(0)
    expect(farOnly.official).toBe(false)
  })

  it('levels glued to the price are trivial and excluded', () => {
    const s = computeTechnicalScore(Array.from({ length: 30 }, () => item([lev({ key: 'r1', status: 'validated', distanceZ: 0.02 })])))
    expect(s.trivialExcluded).toBe(30)
    expect(s.eligibleTests).toBe(0)
    expect(s.score).toBe(0)
  })

  it('repeating the same level is discounted', () => {
    const spam = Array.from({ length: 40 }, (_, i) => item([lev({ key: 's1', status: 'validated', price: 100 })], { market: 'BTC', publishedAt: T0 + i * H, expiresAt: T0 + i * H + 7 * 24 * H }))
    const s = computeTechnicalScore(spam)
    expect(s.duplicatesDiscounted).toBe(40)
    expect(s.adjustedSupport).toBeLessThan(0.5)
  })
})

describe('methodology backtest', () => {
  it('random levels have a low success rate and a low Technical Score', () => {
    const m = getMarket('BTC')
    const r = backtestLevels(getSeries('BTC'), m.annualVol, { samples: 120 })
    expect(r.validated + r.broken).toBeGreaterThan(100)
    expect(r.baselineAccuracy).toBeLessThan(0.5)
    expect(r.passed).toBe(true)
  })
})
