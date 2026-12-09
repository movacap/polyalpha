import { describe, expect, it } from 'vitest'
import { canonicalPayload, validatePrediction, type PredictionInput } from '../../../supabase/functions/_shared/validation'

const now = new Date('2026-12-09T12:00:00Z')
const base: PredictionInput = {
  marketSymbol: 'BTC',
  direction: 'SELL',
  referencePrice: 92_450,
  targetPrice: 87_827.5,
  mode: 'simple',
  expiresAt: '2026-12-16T12:00:00Z',
}
const fields = (r: ReturnType<typeof validatePrediction>) => (r.ok ? [] : r.errors.map((e) => e.field))

describe('validatePrediction (shared client + server rules)', () => {
  it('accepts a valid prediction', () => {
    expect(validatePrediction(base, now)).toEqual({ ok: true })
  })
  it('rejects a SELL target above the reference', () => {
    expect(fields(validatePrediction({ ...base, targetPrice: 95_000 }, now))).toContain('targetPrice')
  })
  it('rejects a BUY target below the reference', () => {
    expect(fields(validatePrediction({ ...base, direction: 'BUY' }, now))).toContain('targetPrice')
  })
  it('rejects trivial targets (< 0.2 %)', () => {
    expect(fields(validatePrediction({ ...base, targetPrice: 92_400 }, now))).toContain('targetPrice')
  })
  it('rejects horizons under 1 hour or over 1 year', () => {
    expect(fields(validatePrediction({ ...base, expiresAt: '2026-12-09T12:30:00Z' }, now))).toContain('expiresAt')
    expect(fields(validatePrediction({ ...base, expiresAt: '2028-01-01T00:00:00Z' }, now))).toContain('expiresAt')
  })
  it('rejects levels in simple mode', () => {
    expect(fields(validatePrediction({ ...base, levels: { r1: 95_000 } }, now))).toContain('levels')
  })
  it('rejects crossing levels in pro mode', () => {
    const r = validatePrediction({ ...base, mode: 'pro', levels: { r1: 97_000, r2: 96_000 } }, now)
    expect(fields(r)).toContain('levels.r1')
  })
  it('rejects a support above the reference', () => {
    expect(fields(validatePrediction({ ...base, mode: 'pro', levels: { s1: 93_000 } }, now))).toContain('levels.s1')
  })
  it('accepts a full ordered ladder with a target level', () => {
    const levels = { r3: 99_000, r2: 97_000, r1: 95_000, s1: 90_000, s2: 88_000, s3: 85_000 }
    expect(validatePrediction({ ...base, mode: 'pro', levels, targetLevel: 's2', targetPrice: 88_000 }, now)).toEqual({ ok: true })
  })
  it('Pro mode requires a target level on the right side, equal to the level', () => {
    const levels = { r1: 95_000, s1: 90_000, s2: 88_000 }
    expect(fields(validatePrediction({ ...base, mode: 'pro', levels }, now))).toContain('targetLevel')
    expect(fields(validatePrediction({ ...base, mode: 'pro', levels, targetLevel: 'r1', targetPrice: 95_000 }, now))).toContain('targetLevel')
    expect(fields(validatePrediction({ ...base, mode: 'pro', levels, targetLevel: 's3' }, now))).toContain('targetLevel')
    expect(fields(validatePrediction({ ...base, mode: 'pro', levels, targetLevel: 's2', targetPrice: 87_000 }, now))).toContain('targetPrice')
  })
  it('Simple mode keeps an independent target and refuses a target level', () => {
    expect(fields(validatePrediction({ ...base, targetLevel: 's1' }, now))).toContain('targetLevel')
  })
  it('canonical payload is key-sorted and stable', () => {
    const a = canonicalPayload({ ...base, levels: { s1: 1, r1: 2 }, authorId: 'u', publishedAt: 'x' })
    const b = canonicalPayload({ ...base, levels: { r1: 2, s1: 1 }, authorId: 'u', publishedAt: 'x' })
    expect(a).toBe(b)
  })
})
