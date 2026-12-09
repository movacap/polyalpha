// ⚠️ MOCK DATA — simulated price history (seeded geometric Brownian motion) and a
// simulated live ticker. Replace with the market data provider in phase 2.
import { gaussian, hashString, mulberry32 } from '../lib/rng'
import type { PricePoint } from '../types'
import { MARKETS, getMarket } from './markets'

export const HOUR = 3600 * 1000
export const DAY = 24 * HOUR
const HISTORY_DAYS = 420

/** All mock data is anchored on this instant (start of the current hour at load time). */
export const MOCK_NOW = Math.floor(Date.now() / HOUR) * HOUR

const cache = new Map<string, PricePoint[]>()

/** Hourly history ending at MOCK_NOW on the market's mock price. */
export function getSeries(symbol: string): PricePoint[] {
  const hit = cache.get(symbol)
  if (hit) return hit
  const m = getMarket(symbol)
  const rand = mulberry32(hashString(symbol) ^ 0x9e3779b9)
  const n = HISTORY_DAYS * 24
  const sigma = m.annualVol * Math.sqrt(1 / (365 * 24))
  const out: PricePoint[] = new Array(n)
  let p = m.price
  // Slow regime drift so charts have trends, not just noise.
  let drift = 0
  for (let i = n - 1; i >= 0; i--) {
    out[i] = { t: MOCK_NOW - (n - 1 - i) * HOUR, p }
    if (i % 240 === 0) drift = (rand() - 0.5) * sigma * 0.25
    p = p * Math.exp(-(drift + sigma * gaussian(rand)))
  }
  cache.set(symbol, out)
  return out
}

export function priceAt(symbol: string, t: number): number {
  const s = getSeries(symbol)
  if (t <= s[0].t) return s[0].p
  if (t >= s[s.length - 1].t) return s[s.length - 1].p
  const idx = Math.floor((t - s[0].t) / HOUR)
  return s[idx].p
}

/* ------------------------------------------------------------------ */
/* Simulated live ticker (shared by every component via subscribe).    */
/* ------------------------------------------------------------------ */
type Listener = () => void
const live = new Map<string, number>(MARKETS.map((m) => [m.symbol, m.price]))
const listeners = new Set<Listener>()
let timer: ReturnType<typeof setInterval> | null = null
const tickRand = mulberry32(42)
let version = 0

function tick() {
  for (const m of MARKETS) {
    const sigma = m.annualVol * Math.sqrt(2.5 / (365 * 24 * 3600))
    const prev = live.get(m.symbol) as number
    // Mean-revert gently toward the anchor so the demo never drifts away.
    const pull = (m.price - prev) / m.price * 0.02
    live.set(m.symbol, prev * Math.exp(pull + sigma * 6 * gaussian(tickRand)))
  }
  version++
  listeners.forEach((l) => l())
}

export function subscribeLive(l: Listener) {
  listeners.add(l)
  if (!timer && typeof window !== 'undefined' && !import.meta.env?.VITEST) timer = setInterval(tick, 2500)
  return () => {
    listeners.delete(l)
    if (listeners.size === 0 && timer) {
      clearInterval(timer)
      timer = null
    }
  }
}
export const liveVersion = () => version
export const getLivePrice = (symbol: string) => live.get(symbol) ?? getMarket(symbol).price
export const getLiveChange = (symbol: string) => {
  const m = getMarket(symbol)
  return (1 + m.change24h) * (getLivePrice(symbol) / m.price) - 1
}
