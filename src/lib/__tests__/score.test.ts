import { describe, expect, it } from 'vitest'
import type { Prediction } from '../../types'
import { computeScore, difficulty, type ScoredItem } from '../score'
import type { Evaluation } from '../tracking'

const DAY = 86_400_000
let n = 0
function item(opts: { movePct: number; days: number; hit: boolean; dir: boolean; at?: number; symbol?: string; author?: string }): ScoredItem {
  const t0 = opts.at ?? Date.parse('2026-01-01T00:00:00Z') + n * 3 * DAY
  const p: Prediction = {
    id: `p${n++}`, authorId: opts.author ?? 'a', marketSymbol: opts.symbol ?? `M${n}`, direction: 'BUY', mode: 'simple',
    referencePrice: 100, targetPrice: 100 * (1 + opts.movePct), levels: {},
    publishedAt: new Date(t0).toISOString(), expiresAt: new Date(t0 + opts.days * DAY).toISOString(),
    timeframe: '30d', fingerprint: '', premium: false,
  }
  const e: Evaluation = {
    status: opts.hit ? 'successful' : 'expired', currentPrice: 100, progress: 0, maxProgress: opts.hit ? 1 : 0.3,
    timeRemainingMs: 0, targetHit: opts.hit, targetHitAt: null, directionCorrect: opts.dir, priceAtExpiry: 100, resolved: true, levels: [],
  }
  return { prediction: p, evaluation: e, market: { annualVol: 0.5 } }
}

describe('PolyAlpha Score', () => {
  it('difficulty is move ÷ expected volatility over the horizon', () => {
    const z = difficulty(item({ movePct: 0.1, days: 365, hit: true, dir: true }).prediction, 0.5)
    expect(z).toBeCloseTo(0.2)
  })

  it('stays between 0 and 100', () => {
    const all = Array.from({ length: 60 }, () => item({ movePct: 0.2, days: 30, hit: true, dir: true }))
    const s = computeScore(all).score
    expect(s).toBeGreaterThan(0)
    expect(s).toBeLessThanOrEqual(100)
  })

  it('ignores trivial predictions: 100 easy wins score below a skilled trader', () => {
    const spam = Array.from({ length: 100 }, () => item({ movePct: 0.003, days: 7, hit: true, dir: true }))
    const skilled = Array.from({ length: 40 }, (_, i) => item({ movePct: 0.15, days: 30, hit: i % 3 !== 0, dir: i % 5 !== 0 }))
    const a = computeScore(spam)
    const b = computeScore(skilled)
    expect(a.trivialExcluded).toBe(100)
    expect(a.score).toBe(0)
    expect(b.score).toBeGreaterThan(a.score)
  })

  it('discounts repetitive duplicate predictions', () => {
    const t = Date.parse('2026-03-01T00:00:00Z')
    const dup = Array.from({ length: 10 }, (_, i) => item({ movePct: 0.1, days: 30, hit: true, dir: true, at: t + i * 3_600_000, symbol: 'BTC' }))
    const r = computeScore(dup)
    expect(r.duplicatesDiscounted).toBe(10)
    expect(r.effectiveSample).toBeLessThan(2)
  })

  it('small samples are shrunk toward the prior and marked provisional', () => {
    const few = Array.from({ length: 3 }, () => item({ movePct: 0.15, days: 30, hit: true, dir: true }))
    const many = Array.from({ length: 60 }, () => item({ movePct: 0.15, days: 30, hit: true, dir: true }))
    const a = computeScore(few)
    const b = computeScore(many)
    expect(a.provisional).toBe(true)
    expect(b.provisional).toBe(false)
    expect(a.score).toBeLessThan(b.score)
  })

  it('consistent results beat streaky results with the same average', () => {
    const steady: ScoredItem[] = []
    const streaky: ScoredItem[] = []
    for (let m = 0; m < 6; m++) {
      for (let i = 0; i < 6; i++) {
        const at = Date.UTC(2026, m, 1 + i * 4)
        steady.push(item({ movePct: 0.15, days: 20, hit: i % 2 === 0, dir: i % 2 === 0, at }))
        streaky.push(item({ movePct: 0.15, days: 20, hit: m % 2 === 0, dir: m % 2 === 0, at }))
      }
    }
    expect(computeScore(steady).consistency).toBeGreaterThan(computeScore(streaky).consistency)
    expect(computeScore(steady).score).toBeGreaterThan(computeScore(streaky).score)
  })
})
