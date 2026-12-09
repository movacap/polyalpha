import { describe, expect, it } from 'vitest'
import { orderedLadder } from '../../../supabase/functions/_shared/validation'
import { clampTarget, defaultLevels, levelBounds, normalizeLevels, setLevel, toggleLevel } from '../levels'

const REF = 100_000
const D = 2

const isOrdered = (levels: ReturnType<typeof defaultLevels>) => {
  const ladder = orderedLadder(REF, levels)
  return ladder.every((l, i) => i === 0 || ladder[i - 1].value > l.value)
}

describe('support / resistance ladder', () => {
  it('builds ordered defaults: R3 > R2 > R1 > ref > S1 > S2 > S3', () => {
    const l = defaultLevels(REF, 0.1, D)
    expect(isOrdered(l)).toBe(true)
    expect(l.r1).toBe(102_500)
    expect(l.s3).toBe(92_500)
  })

  it('prevents R1 from crossing above R2 (slider or manual input)', () => {
    const l = defaultLevels(REF, 0.1, D)
    const next = setLevel(l, 'r1', 999_999, REF, D)
    expect(next.r1).toBe((l.r2 as number) - 0.01)
    expect(isOrdered(next)).toBe(true)
  })

  it('prevents R1 from crossing below the reference price', () => {
    const next = setLevel(defaultLevels(REF, 0.1, D), 'r1', 50_000, REF, D)
    expect(next.r1).toBe(REF + 0.01)
  })

  it('prevents S1 from crossing above the reference and S3 above S2', () => {
    const l = defaultLevels(REF, 0.1, D)
    expect(setLevel(l, 's1', 200_000, REF, D).s1).toBe(REF - 0.01)
    expect(setLevel(l, 's3', 99_000, REF, D).s3).toBe((l.s2 as number) - 0.01)
  })

  it('skips disabled neighbours when computing bounds', () => {
    const l = { ...defaultLevels(REF, 0.1, D), r2: null }
    const b = levelBounds('r1', REF, l, D)
    expect(b.max).toBe((l.r3 as number) - 0.01)
  })

  it('R3 has no upper bound when it is the highest level', () => {
    expect(levelBounds('r3', REF, defaultLevels(REF, 0.1, D), D).max).toBe(Infinity)
  })

  it('places a re-enabled level in its free gap without crossing', () => {
    let l = defaultLevels(REF, 0.1, D)
    l = toggleLevel(l, 'r2', false, REF, 0.1, D)
    expect(l.r2).toBeNull()
    l = toggleLevel(l, 'r2', true, REF, 0.1, D)
    expect(l.r2).toBeGreaterThan(l.r1 as number)
    expect(l.r2).toBeLessThan(l.r3 as number)
  })

  it('stays ordered under 2 000 random edits', () => {
    let l = defaultLevels(REF, 0.2, D)
    const keys = ['r3', 'r2', 'r1', 's1', 's2', 's3'] as const
    let seed = 1
    const rnd = () => ((seed = (seed * 16807) % 2147483647) / 2147483647)
    for (let i = 0; i < 2000; i++) {
      const k = keys[Math.floor(rnd() * keys.length)]
      if (rnd() < 0.1) l = toggleLevel(l, k, l[k] == null, REF, 0.2, D)
      else if (l[k] != null) l = setLevel(l, k, REF * (0.6 + rnd() * 0.8), REF, D)
      expect(isOrdered(l)).toBe(true)
    }
  })

  it('normalizeLevels repairs levels after a reference change', () => {
    const l = normalizeLevels(defaultLevels(REF, 0.1, D), 103_000, D)
    expect(orderedLadder(103_000, l).every((x, i, a) => i === 0 || a[i - 1].value > x.value)).toBe(true)
  })
})

describe('target clamping', () => {
  it('keeps a BUY target above the reference (min 0.2 %)', () => {
    expect(clampTarget(90_000, REF, 'BUY', D)).toBe(100_200)
    expect(clampTarget(110_000, REF, 'BUY', D)).toBe(110_000)
  })
  it('keeps a SELL target below the reference', () => {
    expect(clampTarget(120_000, REF, 'SELL', D)).toBe(99_800)
    expect(clampTarget(87_827.5, REF, 'SELL', D)).toBe(87_827.5)
  })
})
