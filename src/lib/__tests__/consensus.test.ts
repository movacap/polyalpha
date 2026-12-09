import { describe, expect, it } from 'vitest'
import { capWeights, computeConsensus, evaluateSnapshot, isEligible, performanceWeight, selectContributions, weightedQuantile, type Contribution, type TraderPerf } from '../../../supabase/functions/_shared/consensus'

const H = 3600_000
const T = Date.UTC(2026, 5, 1)
const perf = (over: Partial<TraderPerf> = {}): TraderPerf => ({ score: 65, provisional: false, rank: 50, rankedTraders: 1000, samples: 40, ...over })
let n = 0
function c(over: Partial<Contribution> = {}): Contribution {
  const i = n++
  return { predictionId: `p${i}`, traderId: `t${i}`, kind: 'human', verified: false, asset: 'BTC', horizon: '7d', direction: 'BUY', referencePrice: 100, targetPrice: 105, publishedAt: T - 24 * H, expiresAt: T + 6 * 24 * H, ...over }
}
const base = { asset: 'BTC', horizon: '7d' as const, group: 'all' as const, mode: 'weighted' as const, t: T, currentPrice: 100, annualVol: 0.5 }

describe('PolAlpha Consensus engine', () => {
  it('weighted quantiles', () => {
    expect(weightedQuantile([1, 2, 3], [1, 1, 1], 0.5)).toBe(2)
    expect(weightedQuantile([1, 2, 100], [1, 1, 1], 0.5)).toBe(2)
    expect(weightedQuantile([1, 10], [9, 1], 0.5)).toBeLessThan(2)
  })

  it('never mixes horizons and excludes stale or expired predictions', () => {
    expect(isEligible(c({ horizon: '24h' }), T, '7d')).toBe(false)
    expect(isEligible(c({ publishedAt: T - 6 * 24 * H }), T, '7d')).toBe(false) // less than 25 % of the horizon left
    expect(isEligible(c({ expiresAt: T }), T, '7d')).toBe(false)
    expect(isEligible(c({ publishedAt: T + H }), T, '7d')).toBe(false) // published after the snapshot
    expect(isEligible(c(), T, '7d')).toBe(true)
  })

  it('keeps one contribution per trader: the latest one', () => {
    const a = c({ traderId: 'x', publishedAt: T - 30 * H, direction: 'SELL' })
    const b = c({ traderId: 'x', publishedAt: T - 2 * H, direction: 'BUY' })
    const sel = selectContributions([a, b], T, '7d')
    expect(sel).toHaveLength(1)
    expect(sel[0].predictionId).toBe(b.predictionId)
  })

  it('reports insufficient data below the participation threshold', () => {
    const s = computeConsensus({ ...base, contributions: [c(), c(), c()], perfOf: () => perf() })
    expect(s.status).toBe('insufficient')
    expect(s.target).toBeNull()
    expect(s.confidence.level).toBe('insufficient')
  })

  it('computes sentiment, robust targets and human / AI split', () => {
    const cs = [...Array.from({ length: 7 }, () => c({ targetPrice: 106 })), ...Array.from({ length: 3 }, () => c({ direction: 'SELL', targetPrice: 96, kind: 'ai' }))]
    const s = computeConsensus({ ...base, mode: 'community', contributions: cs, perfOf: () => perf() })
    expect(s.status).toBe('ok')
    expect(s.bullishPct).toBeCloseTo(0.7)
    expect(s.target!.median).toBeCloseTo(106)
    expect(s.target!.bullMedian).toBeCloseTo(106)
    expect(s.target!.bearMedian).toBeCloseTo(96)
    expect(s.ai.bullishPct).toBe(0)
    expect(s.human.bullishPct).toBe(1)
    expect(s.target!.p25).toBeLessThanOrEqual(s.target!.p75)
  })

  it('an absurd target cannot move the consensus target', () => {
    const cs = [...Array.from({ length: 20 }, () => c({ targetPrice: 105 })), c({ targetPrice: 10_000 })]
    const s = computeConsensus({ ...base, mode: 'community', contributions: cs, perfOf: () => perf() })
    expect(s.target!.median).toBeCloseTo(105)
    expect(s.target!.mean).toBeLessThan(110)
  })

  it('weights traders by performance tier, confidence and relevance', () => {
    expect(performanceWeight(perf({ score: 95 }))).toBeGreaterThan(performanceWeight(perf({ score: 85 })))
    expect(performanceWeight(perf({ score: 85 }))).toBeGreaterThan(performanceWeight(perf({ score: 70 })))
    expect(performanceWeight(perf({ score: 70 }))).toBeGreaterThan(performanceWeight(perf({ score: 40 })))
    expect(performanceWeight(perf({ provisional: true, score: 99 }))).toBeLessThan(performanceWeight(perf({ score: 40 })))
    expect(performanceWeight(perf({ samples: 2 }))).toBeLessThan(performanceWeight(perf({ samples: 200 })))
  })

  it('no trader or organization can dominate the weighted consensus', () => {
    const star = c({ traderId: 'star', direction: 'SELL', targetPrice: 90 })
    const crowd = Array.from({ length: 30 }, () => c({ direction: 'BUY' }))
    const s = computeConsensus({ ...base, contributions: [star, ...crowd], perfOf: (id) => (id === 'star' ? perf({ score: 99, samples: 5000 }) : perf({ score: 40, samples: 12 })) })
    expect(s.top.find((x) => x.traderId === 'star')!.share).toBeLessThanOrEqual(0.0501)
    const w = capWeights([...Array.from({ length: 10 }, (_, i) => ({ id: `o${i}`, org: 'Lab', w: 10 })), ...Array.from({ length: 30 }, (_, i) => ({ id: `s${i}`, org: null, w: 1 }))], 0.05, 0.15)
    const total = [...w.values()].reduce((a, b) => a + b, 0)
    const lab = [...w.entries()].filter(([k]) => k.startsWith('o')).reduce((a, [, v]) => a + v, 0)
    expect(lab / total).toBeLessThanOrEqual(0.1501)
  })

  it('performance is read as of the snapshot time only', () => {
    const seen: number[] = []
    computeConsensus({ ...base, contributions: Array.from({ length: 6 }, () => c()), perfOf: (_, t) => (seen.push(t), perf()) })
    expect(seen.every((t) => t === T)).toBe(true)
  })

  it('filters trader groups', () => {
    const cs = Array.from({ length: 12 }, (_, i) => c({ kind: i < 6 ? 'ai' : 'human', verified: i % 2 === 0 }))
    const perfOf = (id: string) => perf({ rank: Number(id.slice(1)) % 300 })
    expect(computeConsensus({ ...base, group: 'ai', contributions: cs, perfOf }).traders).toBe(6)
    expect(computeConsensus({ ...base, group: 'verified', contributions: cs, perfOf }).traders).toBe(6)
    expect(computeConsensus({ ...base, group: 'top1pct', contributions: cs, perfOf: () => perf({ rank: 500 }) }).traders).toBe(0)
  })

  it('aggregates support / resistance levels in strict order and never invents them', () => {
    const lv = (r: number) => ({ r3: 100 * (1 + 3 * r), r2: 100 * (1 + 2 * r), r1: 100 * (1 + r), s1: 100 * (1 - r), s2: 100 * (1 - 2 * r) })
    const cs = Array.from({ length: 8 }, (_, i) => c({ levels: lv(0.01 + i * 0.001) }))
    const s = computeConsensus({ ...base, contributions: cs, perfOf: () => perf() })
    const L = s.levels
    expect(L.r3!.price).toBeGreaterThan(L.r2!.price)
    expect(L.r2!.price).toBeGreaterThan(L.r1!.price)
    expect(L.r1!.price).toBeGreaterThan(100)
    expect(L.s1!.price).toBeLessThan(100)
    expect(L.s1!.price).toBeGreaterThan(L.s2!.price)
    expect(L.s3).toBeNull() // nobody published S3
    expect(L.r1!.contributors).toBe(8)
  })

  it('evaluates a snapshot only on prices after it, and ignores trivial targets', () => {
    const cs = Array.from({ length: 10 }, () => c({ targetPrice: 110 }))
    const s = computeConsensus({ ...base, mode: 'community', contributions: cs, perfOf: () => perf() })
    const path = [{ t: T - H, p: 200 }, { t: T + H, p: 104 }, { t: T + 48 * H, p: 111 }, { t: T + 7 * 24 * H, p: 107 }, { t: T + 8 * 24 * H, p: 50 }]
    const o = evaluateSnapshot(s, path, 0.5)!
    expect(o.directionCorrect).toBe(true)
    expect(o.targetHit).toBe(true)
    expect(o.finalPrice).toBe(107)
    const near = computeConsensus({ ...base, mode: 'community', contributions: Array.from({ length: 10 }, () => c({ targetPrice: 100.2 })), perfOf: () => perf() })
    expect(evaluateSnapshot(near, path, 0.5)!.targetHit).toBeNull()
  })
})
