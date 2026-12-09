/**
 * Verified Trader Card: the frozen set of statistics printed on a shareable
 * card, plus its verification id. Pure functions only, so the same payload is
 * produced in the browser, in tests and by the build-time share data used for
 * Open Graph images.
 *
 * Integrity rules:
 * - every card has a verification id and a generation date;
 * - a provisional PolAlpha Score or Technical Score is printed as provisional,
 *   never as verified;
 * - simulated (phase 1) data is always labelled as such;
 * - figures are prediction accuracy, never investment returns.
 */
import type { TechnicalBreakdown } from '../../supabase/functions/_shared/technicalScore'
import type { ScoreBreakdown } from './score'

export type CardFormat = 'square' | 'portrait' | 'landscape' | 'story'
export const CARD_FORMATS: { id: CardFormat; label: string; w: number; h: number; use: string }[] = [
  { id: 'square', label: 'Square', w: 1080, h: 1080, use: 'Instagram, X, LinkedIn' },
  { id: 'portrait', label: 'Portrait', w: 1080, h: 1350, use: 'Instagram, LinkedIn feed' },
  { id: 'landscape', label: 'Landscape', w: 1200, h: 630, use: 'X, LinkedIn, Telegram, Discord links' },
  { id: 'story', label: 'Story', w: 1080, h: 1920, use: 'Stories, WhatsApp status' },
]

export interface TraderCardPayload {
  verificationId: string
  traderId: string
  handle: string
  name: string
  kind: 'human' | 'ai'
  score: number
  provisional: boolean
  directionPct: number
  targetPct: number
  supportPct: number | null
  resistancePct: number | null
  technicalScore: number | null
  technicalProvisional: boolean
  rank: number | null
  rankedOf: number
  resolved: number
  period: string
  generatedAt: string
  simulated: boolean
}

/** FNV-1a 32-bit, twice with different seeds: stable, dependency-free fingerprint. */
function fnv(s: string, seed = 0x811c9dc5) {
  let h = seed >>> 0
  for (let i = 0; i < s.length; i++) {
    h ^= s.charCodeAt(i)
    h = Math.imul(h, 0x01000193) >>> 0
  }
  return h >>> 0
}
const B32 = '0123456789ABCDEFGHJKMNPQRSTVWXYZ'
function base32(n: number, len: number) {
  let out = ''
  for (let i = 0; i < len; i++) {
    out = B32[n % 32] + out
    n = Math.floor(n / 32)
  }
  return out
}

/** Canonical string of every printed figure: the verification id changes if any figure changes. */
export function canonical(p: Omit<TraderCardPayload, 'verificationId'>) {
  return [p.traderId, p.score.toFixed(1), p.provisional ? 'P' : 'O', p.directionPct.toFixed(1), p.targetPct.toFixed(1), p.supportPct?.toFixed(1) ?? '-', p.resistancePct?.toFixed(1) ?? '-', p.technicalScore?.toFixed(1) ?? '-', p.technicalProvisional ? 'P' : 'O', p.rank ?? '-', p.resolved, p.period, p.generatedAt, p.simulated ? 'SIM' : 'LIVE'].join('|')
}

export function verificationIdOf(p: Omit<TraderCardPayload, 'verificationId'>) {
  const c = canonical(p)
  return `PA-${base32(fnv(c), 4)}-${base32(fnv(c, 0x2545f491), 4)}`
}

export const isVerificationId = (s: string) => /^PA-[0-9A-HJKMNP-TV-Z]{4}-[0-9A-HJKMNP-TV-Z]{4}$/.test(s)

export function buildTraderCard(input: {
  trader: { id: string; handle: string; displayName: string; kind: 'human' | 'ai'; joinedAt: string }
  breakdown: ScoreBreakdown
  technical: TechnicalBreakdown
  rank: number | null
  rankedOf: number
  /** Generation time: rounded to the minute so the id is reproducible. */
  now: number
  simulated: boolean
}): TraderCardPayload {
  const { trader, breakdown: b, technical: t } = input
  const generatedAt = new Date(Math.floor(input.now / 60_000) * 60_000).toISOString()
  const since = new Date(trader.joinedAt)
  const base: Omit<TraderCardPayload, 'verificationId'> = {
    traderId: trader.id,
    handle: trader.handle,
    name: trader.displayName,
    kind: trader.kind,
    score: Math.round(b.score * 10) / 10,
    provisional: b.provisional,
    directionPct: Math.round(b.directionRate * 1000) / 10,
    targetPct: Math.round(b.targetRate * 1000) / 10,
    supportPct: t.supportAccuracy == null ? null : Math.round(t.supportAccuracy * 1000) / 10,
    resistancePct: t.resistanceAccuracy == null ? null : Math.round(t.resistanceAccuracy * 1000) / 10,
    technicalScore: t.tested > 0 ? Math.round(t.score * 10) / 10 : null,
    technicalProvisional: !t.official,
    // A provisional trader is never shown with a rank.
    rank: b.provisional ? null : input.rank,
    rankedOf: input.rankedOf,
    resolved: b.resolved,
    period: `Since ${since.toLocaleString('en', { month: 'short', year: 'numeric', timeZone: 'UTC' })}`,
    generatedAt,
    simulated: input.simulated,
  }
  return { ...base, verificationId: verificationIdOf(base) }
}

export function shareText(p: TraderCardPayload) {
  const score = p.provisional ? `Provisional PolAlpha Score ${p.score.toFixed(1)}/100` : `PolAlpha Score ${p.score.toFixed(1)}/100`
  const rank = p.rank ? ` · #${p.rank} of ${p.rankedOf}` : ''
  return `My verified prediction performance on PolAlpha: ${score}${rank}, ${p.directionPct.toFixed(1)} % of directions correct over ${p.resolved} resolved predictions.${p.simulated ? ' (demo data)' : ''} Predict. Prove. Earn.`
}

/** Text signature for a TradingView profile or idea (copied by the user, never posted for them). */
export function tradingViewSignature(p: TraderCardPayload, url: string) {
  return `Verified on PolAlpha · ${p.provisional ? 'Provisional score' : 'Score'} ${p.score.toFixed(1)}/100 · ${p.directionPct.toFixed(1)} % directions correct · ${p.resolved} resolved predictions · ${url}`
}

export function profileUrl(origin: string, handle: string, ref: { platform: string; v?: string }) {
  const q = new URLSearchParams({ ref: ref.platform })
  if (ref.v) q.set('v', ref.v)
  return `${origin}/trader/${handle}?${q.toString()}`
}
