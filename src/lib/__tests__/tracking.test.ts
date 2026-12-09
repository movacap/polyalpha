import { describe, expect, it } from 'vitest'
import type { Prediction, PricePoint } from '../../types'
import { evaluatePrediction } from '../tracking'

const H = 3600_000
const T0 = Date.parse('2026-01-01T00:00:00Z')
const pred = (over: Partial<Prediction> = {}): Prediction => ({
  id: 'p', authorId: 'a', marketSymbol: 'BTC', direction: 'BUY', mode: 'pro',
  referencePrice: 100, targetPrice: 110, levels: { r1: 105, s1: 95 },
  publishedAt: new Date(T0).toISOString(), expiresAt: new Date(T0 + 10 * H).toISOString(),
  timeframe: 'custom', fingerprint: 'x', premium: false, ...over,
})
const series = (prices: number[]): PricePoint[] => prices.map((p, i) => ({ t: T0 + i * H, p }))

describe('evaluatePrediction', () => {
  it('is active with progress while before expiry', () => {
    const e = evaluatePrediction(pred(), series([100, 102, 104, 105.5]), T0 + 3 * H)
    expect(e.status).toBe('active')
    expect(e.progress).toBeCloseTo(0.55)
    expect(e.directionCorrect).toBeNull()
    expect(e.timeRemainingMs).toBe(7 * H)
    expect(e.levels.find((l) => l.key === "s1")?.touched).toBe(false)
  })

  it('is successful as soon as the target is hit, with timestamp', () => {
    const e = evaluatePrediction(pred(), series([100, 104, 106, 111, 103]), T0 + 9 * H)
    expect(e.status).toBe('successful')
    expect(e.targetHitAt).toBe(T0 + 3 * H)
    expect(e.directionCorrect).toBe(true)
    expect(e.levels.find((l) => l.key === 'r1')?.touchedAt).toBe(T0 + 2 * H)
  })

  it('is expired with direction measured at expiry', () => {
    const s = series([100, 101, 103, 104, 102, 101, 102, 103, 104, 105, 106, 140])
    const e = evaluatePrediction(pred(), s, T0 + 20 * H)
    expect(e.status).toBe('expired')
    expect(e.targetHit).toBe(false) // the 140 print is after expiry
    expect(e.priceAtExpiry).toBe(106)
    expect(e.directionCorrect).toBe(true)
    expect(e.maxProgress).toBeCloseTo(0.6)
  })

  it('handles SELL predictions and wrong direction', () => {
    const s = series([100, 101, 102, 103, 104, 105, 106, 107, 108, 109, 110])
    const e = evaluatePrediction(pred({ direction: 'SELL', targetPrice: 90, levels: {} }), s, T0 + 11 * H)
    expect(e.status).toBe('expired')
    expect(e.directionCorrect).toBe(false)
    expect(e.progress).toBe(-1)
  })

  it('uses the live price for active predictions', () => {
    const e = evaluatePrediction(pred(), series([100, 101]), T0 + 2 * H, 112)
    expect(e.status).toBe('successful')
  })
})
