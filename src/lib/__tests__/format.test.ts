import { afterEach, describe, expect, it } from 'vitest'
import { formatPct, formatPrice, parseNumber, setLocale } from '../format'

const norm = (s: string) => s.replace(/[  ]/g, ' ')

describe('format', () => {
  afterEach(() => setLocale('fr-CA'))

  it('formats prices with thousands separators (fr-CA default)', () => {
    setLocale('fr-CA')
    expect(norm(formatPrice(87827.5))).toBe('87 827,50 $')
  })

  it('formats prices in en-US', () => {
    setLocale('en-US')
    expect(formatPrice(87827.5)).toBe('$87,827.50')
  })

  it('formats signed percentages', () => {
    setLocale('fr-CA')
    expect(norm(formatPct(-0.05))).toBe('−5,00 %')
    expect(norm(formatPct(0.1234))).toBe('+12,34 %')
  })

  it.each([
    ['87 827,50', 87827.5],
    ['87,827.50', 87827.5],
    ['87827.5', 87827.5],
    ['87.827,50', 87827.5],
    ['1 234', 1234],
    ['1,234,567', 1234567],
    ['0,5', 0.5],
    ['1.1642', 1.1642],
    ['87 827,50 $', 87827.5],
    ['abc', null],
    ['', null],
  ])('parses %s', (raw, expected) => {
    expect(parseNumber(raw)).toBe(expected)
  })
})
