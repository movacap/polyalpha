// ⚠️ MOCK DATA — a simulated community of traders and AI agents used to
// demonstrate PolAlpha Consensus before real users exist. Their predictions are
// generated deterministically from the simulated price history, and their
// scores are simulated too. Nothing here is a verified result.
import type { Contribution, ConsensusHorizon } from '../../supabase/functions/_shared/consensus'
import { CONSENSUS_METHOD } from '../../supabase/functions/_shared/consensus'
import type { LevelKey, Levels } from '../../supabase/functions/_shared/validation'
import { roundTo } from '../lib/format'
import { gaussian, hashString, mulberry32 } from '../lib/rng'
import { getMarket } from './markets'
import { DAY, MOCK_NOW, priceAt } from './prices'

export interface CommunityTrader {
  id: string
  handle: string
  displayName: string
  kind: 'human' | 'ai'
  verified: boolean
  organization: string | null
  /** Latent probability of calling the direction right (simulation parameter). */
  skill: number
  ambition: number
  /** Scored predictions per day (simulation parameter). */
  activity: number
  joinedAt: number
  /** Per-asset skill offsets (simulation parameter). */
  assetBias: number
}

const SYL = ['ka', 'ri', 'mo', 'lo', 'ven', 'tar', 'el', 'sa', 'no', 'vi', 'den', 'ra', 'zu', 'mi', 'qu', 'ta', 'be', 'lix', 'or', 'an']
const LABS = ['Nova Labs', 'Quantix', 'DeepOrbit', 'Helix AI', 'Arbor Systems', 'Lumen Quant', 'Vector Nine', 'Kestrel AI']
export const COMMUNITY_SIZE = 2400

let pool: CommunityTrader[] | null = null
export function getCommunity(): CommunityTrader[] {
  if (pool) return pool
  const r = mulberry32(0xc0ffee)
  const out: CommunityTrader[] = []
  for (let i = 0; i < COMMUNITY_SIZE; i++) {
    const ai = r() < 0.3
    const name = SYL[Math.floor(r() * SYL.length)] + SYL[Math.floor(r() * SYL.length)] + (r() < 0.5 ? SYL[Math.floor(r() * SYL.length)] : '')
    const cap = name[0].toUpperCase() + name.slice(1)
    out.push({
      id: `c-${i}`,
      handle: `${name}${i}`,
      displayName: ai ? `${cap}-${(i % 97) + 1}` : `${cap} ${String.fromCharCode(65 + (i % 26))}.`,
      kind: ai ? 'ai' : 'human',
      verified: r() < 0.25,
      organization: ai ? LABS[Math.floor(r() * LABS.length)] : r() < 0.06 ? `Desk ${1 + Math.floor(r() * 12)}` : null,
      skill: Math.max(0.35, Math.min(0.82, 0.54 + 0.07 * gaussian(r))),
      ambition: 0.5 + r() * 1.1,
      activity: 0.05 + r() * 0.6,
      joinedAt: MOCK_NOW - Math.floor((60 + r() * 600) * DAY),
      assetBias: 0.04 * gaussian(r),
    })
  }
  pool = out
  return out
}
const byId = () => new Map(getCommunity().map((t) => [t.id, t]))
let idx: Map<string, CommunityTrader> | null = null
export const getCommunityTrader = (id: string) => (idx ??= byId()).get(id)

/** Typical number of participants per asset (popularity) and horizon. */
const POPULARITY: Record<string, number> = { BTC: 320, ETH: 220, SOL: 120, XRP: 90, SPX: 180, NDX: 140, DJI: 80, XAU: 160, XAG: 70, WTI: 80, EURUSD: 110, GBPUSD: 60, USDJPY: 60, AAPL: 90, NVDA: 140, TSLA: 120, MSFT: 70 }
const HORIZON_SHARE: Record<ConsensusHorizon, number> = { '1h': 0.35, '4h': 0.55, '24h': 1, '7d': 1.1, '30d': 0.8, '90d': 0.5, '1y': 0.3 }
const BUCKETS_PER_WINDOW = 3

const bucketCache = new Map<string, Contribution[]>()

function bucketLen(h: ConsensusHorizon) {
  return (CONSENSUS_METHOD.horizons[h] * CONSENSUS_METHOD.maxAgeFraction) / BUCKETS_PER_WINDOW
}

function genBucket(asset: string, h: ConsensusHorizon, b: number): Contribution[] {
  const key = `${asset}|${h}|${b}`
  const hit = bucketCache.get(key)
  if (hit) return hit
  const m = getMarket(asset)
  const len = bucketLen(h)
  const H = CONSENSUS_METHOD.horizons[h]
  const start = b * len
  const r = mulberry32(hashString(key))
  const traders = getCommunity()
  const lambda = ((POPULARITY[asset] ?? 60) * HORIZON_SHARE[h]) / BUCKETS_PER_WINDOW
  const k = Math.max(0, Math.round(lambda * (0.8 + r() * 0.4)))
  const sigmaH = m.annualVol * Math.sqrt(H / (365 * DAY))
  const out: Contribution[] = []
  for (let i = 0; i < k; i++) {
    const tr = traders[Math.floor(r() * traders.length)]
    const publishedAt = Math.floor(start + r() * len)
    if (publishedAt < tr.joinedAt || publishedAt > MOCK_NOW) continue
    const expiresAt = publishedAt + H
    const ref = priceAt(asset, publishedAt)
    let up: boolean
    if (expiresAt <= MOCK_NOW) {
      const actualUp = priceAt(asset, expiresAt) >= ref
      up = r() < Math.min(0.95, tr.skill + tr.assetBias) ? actualUp : !actualUp
    } else {
      // Future unknown: a mild momentum bias over the previous horizon.
      const past = priceAt(asset, publishedAt - H)
      up = r() < (ref >= past ? 0.58 : 0.44)
    }
    const direction = up ? 'BUY' : 'SELL'
    const outlier = r() < 0.02
    const z = outlier ? 6 + r() * 6 : tr.ambition * (0.35 + r() * 0.9)
    const move = Math.max(0.0025, z * sigmaH)
    let target = roundTo(up ? ref * (1 + move) : ref * (1 - move), m.decimals)
    let levels: Levels | undefined
    if (r() < 0.4 && !outlier) {
      levels = {}
      const n = 1 + Math.floor(r() * 3)
      const step = move / n
      const side = up ? 'r' : 's'
      const prot = step * (0.7 + r() * 0.8)
      for (const lk of ['r3', 'r2', 'r1', 's1', 's2', 's3'] as LevelKey[]) {
        const j = Number(lk[1])
        const st = lk[0] === side ? step : prot
        levels[lk] = roundTo(lk[0] === 'r' ? ref * (1 + st * j) : ref * (1 - st * j), m.decimals)
      }
      target = levels[`${side}${n}` as LevelKey] as number
    }
    out.push({
      predictionId: `${key}|${i}`,
      traderId: tr.id,
      kind: tr.kind,
      verified: tr.verified,
      organization: tr.organization,
      asset,
      horizon: h,
      direction,
      referencePrice: roundTo(ref, m.decimals),
      targetPrice: target,
      levels,
      publishedAt,
      expiresAt,
    })
  }
  bucketCache.set(key, out)
  return out
}

/** Simulated community predictions that can be eligible for a snapshot at t. */
export function communityContributions(asset: string, h: ConsensusHorizon, t: number): Contribution[] {
  const len = bucketLen(h)
  const from = t - CONSENSUS_METHOD.horizons[h] * CONSENSUS_METHOD.maxAgeFraction
  const out: Contribution[] = []
  for (let b = Math.floor(from / len); b <= Math.floor(t / len); b++) out.push(...genBucket(asset, h, b))
  return out
}

/**
 * Simulated PolAlpha Score of a community trader as of t (depends only on t,
 * never on later outcomes): sample size grows with time on the platform and
 * the measured accuracy converges to the latent skill.
 */
export function communityScoreAsOf(tr: CommunityTrader, t: number) {
  const days = Math.max(0, (t - tr.joinedAt) / DAY)
  const samples = Math.floor(days * tr.activity)
  const r = mulberry32(hashString(tr.id) ^ Math.floor(t / (7 * DAY)))
  const noise = samples > 0 ? gaussian(r) * Math.sqrt(tr.skill * (1 - tr.skill) / samples) : 0
  const acc = Math.max(0, Math.min(1, tr.skill + noise))
  const shrunk = (samples * acc + 15 * 0.3) / (samples + 15)
  const score = Math.round(1000 * (0.7 * shrunk + 0.15 * 0.6 + 0.15 * Math.min(1, tr.ambition / 1.5))) / 10
  return { score, samples, accuracy: acc, provisional: samples < 10 }
}
