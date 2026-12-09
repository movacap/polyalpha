import { describe, expect, it } from 'vitest'
import { mergeLevels, spreadLabels, toCandles } from '../candles'

const H = 3600_000
const series = [100, 102, 101, 105, 103, 104, 99, 100].map((p, i) => ({ t: i * H, p }))

describe('candles', () => {
  it('aggregates hourly closes into 4H OHLC candles', () => {
    const c = toCandles(series, 4 * H, 0, 10 * H)
    expect(c).toHaveLength(2)
    expect(c[0]).toEqual({ t: 0, open: 100, high: 105, low: 100, close: 105 })
    expect(c[1]).toEqual({ t: 4 * H, open: 105, high: 105, low: 99, close: 100 })
  })
  it('never invents future candles: the live price only extends up to now', () => {
    const c = toCandles(series, 4 * H, 0, 7 * H, { t: 7.5 * H, p: 110 })
    expect(c[c.length - 1].close).toBe(110)
    expect(c[c.length - 1].t).toBeLessThanOrEqual(7.5 * H)
  })
  it('merges a target that coincides with a level', () => {
    const m = mergeLevels([{ key: 'R1', price: 105 }, { key: 'Target', price: 105.01 }, { key: 'Ref', price: 100 }])
    expect(m).toHaveLength(2)
    expect(m[0].name).toBe('Target · R1')
  })
  it('spreads overlapping labels while keeping order and bounds', () => {
    const y = spreadLabels([10, 12, 13, 200], 18, 0, 300)
    expect(y).toEqual([10, 28, 46, 200])
    const z = spreadLabels([290, 295, 299], 18, 0, 300)
    expect(z[2]).toBe(300)
    expect(z[1]).toBe(282)
  })
})
