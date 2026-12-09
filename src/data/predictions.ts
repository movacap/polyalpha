// ⚠️ MOCK DATA — predictions generated deterministically from the simulated price history.
import { LEVEL_KEYS, type LevelKey, type Levels } from '../../supabase/functions/_shared/validation'
import { roundTo } from '../lib/format'
import { hashString, mulberry32 } from '../lib/rng'
import { TIMEFRAMES } from '../lib/timeframes'
import type { Prediction, TimeframeId } from '../types'
import { MARKETS, getMarket } from './markets'
import { DAY, HOUR, MOCK_NOW, priceAt } from './prices'
import { CURRENT_USER, TRADERS, type TraderProfileSeed } from './traders'

const HISTORY_WINDOW = 330 * DAY

function pseudoFingerprint(seed: string) {
  const r = mulberry32(hashString(seed))
  let s = ''
  for (let i = 0; i < 64; i++) s += Math.floor(r() * 16).toString(16)
  return s
}

/** Mock only: how well a trader places supports and resistances (0–0.9). */
const levelSkill = (t: TraderProfileSeed) => Math.max(0, Math.min(0.9, (t.skill - 0.5) * 3.5 + (hashString(t.handle) % 10) / 40 - 0.1))

function generateFor(t: TraderProfileSeed): Prediction[] {
  const rand = mulberry32(hashString(t.id))
  const markets = MARKETS.filter((m) => t.specialties.includes(m.assetClass))
  const spammer = t.style === 'spammer'
  const tfs: TimeframeId[] = spammer ? ['1h', '4h'] : ['4h', '24h', '7d', '7d', '30d', '30d', '90d', '24h', '1y']
  const out: Prediction[] = []
  const joined = Math.max(Date.parse(t.joinedAt), MOCK_NOW - HISTORY_WINDOW)
  for (let i = 0; i < t.count; i++) {
    const m = spammer ? getMarket('BTC') : markets[Math.floor(rand() * markets.length)]
    const tf = tfs[Math.floor(rand() * tfs.length)]
    const horizon = TIMEFRAMES.find((x) => x.id === tf)!.ms as number
    // ~12 % of predictions are still active.
    const active = rand() < 0.12
    const publishedAt = active
      ? MOCK_NOW - Math.floor(rand() * Math.min(horizon, 20 * DAY) / HOUR) * HOUR - HOUR
      : joined + Math.floor((rand() * Math.max(DAY, MOCK_NOW - horizon - joined)) / HOUR) * HOUR
    const expiresAt = publishedAt + horizon
    const ref = priceAt(m.symbol, publishedAt)
    const future = priceAt(m.symbol, Math.min(expiresAt, MOCK_NOW))
    const actualUp = future >= ref
    const correct = rand() < t.skill
    const direction = (actualUp === correct ? 'BUY' : 'SELL') as Prediction['direction']
    const sigmaT = m.annualVol * Math.sqrt(horizon / (365 * DAY))
    const z = spammer ? 0.05 + rand() * 0.1 : t.ambition * (0.5 + rand())
    const move = Math.max(0.0025, z * sigmaT)
    let target = roundTo(direction === 'BUY' ? ref * (1 + move) : ref * (1 - move), m.decimals)
    const pro = !spammer && rand() < 0.45
    const levels: Levels = {}
    let targetLevel: LevelKey | null = null
    if (pro) {
      // Pro: the target IS one of the trader's levels (R1–R3 for BUY, S1–S3 for SELL).
      // Mock: careful analysts more often target their first level.
      const n = rand() < levelSkill(t) * 0.6 ? 1 : 1 + Math.floor(rand() * 3)
      const step = move / n
      const side = direction === 'BUY' ? 'r' : 's'
      targetLevel = `${side}${n}` as LevelKey
      // Mock "chart reading" skill: a skilled analyst's protective levels (supports on a
      // BUY, resistances on a SELL) sit closer to the real turning point of the period.
      let protectStep = step
      const end = Math.min(expiresAt, MOCK_NOW)
      if (end > publishedAt + 3 * HOUR && rand() < levelSkill(t)) {
        let extreme = ref
        for (let x = publishedAt + HOUR; x <= end; x += HOUR) {
          const v = priceAt(m.symbol, x)
          extreme = direction === 'BUY' ? Math.min(extreme, v) : Math.max(extreme, v)
        }
        // The closest protective level sits on the turning point (within a small error).
        const dist = (Math.abs(extreme - ref) / ref) * (0.97 + rand() * 0.06)
        if (dist > 0.001 && dist * 3 < 0.9) protectStep = dist
      }
      for (const k of LEVEL_KEYS) {
        if (k === targetLevel || rand() < 0.75) {
          const i = Number(k[1])
          const sideStep = k[0] === side ? step : protectStep
          levels[k] = roundTo(k.startsWith('r') ? ref * (1 + sideStep * i) : ref * (1 - sideStep * i), m.decimals)
        }
      }
      target = levels[targetLevel] as number
    }
    out.push({
      id: `${t.id}-${i}`,
      authorId: t.id,
      marketSymbol: m.symbol,
      direction,
      mode: pro ? 'pro' : 'simple',
      referencePrice: roundTo(ref, m.decimals),
      targetPrice: target,
      levels,
      targetLevel,
      publishedAt: new Date(publishedAt).toISOString(),
      expiresAt: new Date(expiresAt).toISOString(),
      timeframe: tf,
      fingerprint: pseudoFingerprint(`${t.id}-${i}`),
      // Same random draw as before (keeps the seeded history stable); only premium traders publish premium predictions.
      premium: (rand() < 0.7) && t.premiumEnabled,
    })
  }
  return out.sort((a, b) => Date.parse(b.publishedAt) - Date.parse(a.publishedAt))
}

let all: Prediction[] | null = null
export function getSeedPredictions(): Prediction[] {
  if (!all) all = [...TRADERS, CURRENT_USER].flatMap(generateFor)
  return all
}
