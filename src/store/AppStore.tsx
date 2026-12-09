import { createContext, useCallback, useContext, useEffect, useMemo, useReducer, useRef, useSyncExternalStore, type ReactNode } from 'react'
import { canonicalPayload, validatePrediction, type PredictionInput } from '../../supabase/functions/_shared/validation'
import { SEED_FLAGS, SEED_REPORTS, type ManipulationFlag, type Report } from '../data/admin'
import { MARKETS } from '../data/markets'
import { getSeedPredictions } from '../data/predictions'
import { getLivePrice, liveVersion, subscribeLive } from '../data/prices'
import { CURRENT_USER_ID, TRADERS, getTrader } from '../data/traders'
import { evaluate } from '../lib/evaluations'
import { roundTo, setLocale } from '../lib/format'
import { DEFAULT_PRICING, type PlatformPricing } from '../lib/monetization'
import { mulberry32 } from '../lib/rng'
import { computeTraderStats, filterPredictions, type BoardFilter, type TraderStats } from '../lib/stats'
import type { Prediction, TimeframeId } from '../types'

export interface AppNotification {
  id: string
  kind: 'new_prediction' | 'result' | 'level' | 'system'
  title: string
  body: string
  at: string
  read: boolean
  predictionId?: string
}

export interface Settings {
  locale: string
  push: boolean
  notifyNew: boolean
  notifyResults: boolean
  notifyLevels: boolean
  /** Your own premium offer: off by default, no price until you set one. */
  premiumEnabled: boolean
  monthlyPrice: number | null
}

export interface SubscriptionInfo {
  priceUsd: number
  since: string
  renewsAt: string
  /** Cancelled: access continues until renewsAt, then ends. Following is unaffected. */
  cancelAtPeriodEnd: boolean
}

export interface ApiKey {
  id: string
  name: string
  prefix: string
  createdAt: string
  revoked: boolean
}

export type AlertKind = 'bullish_above' | 'bearish_above' | 'direction_change' | 'target_change' | 'top_traders_strong' | 'human_ai_divergence' | 'level_reached' | 'level_validated_broken'
export interface ConsensusAlert {
  id: string
  asset: string
  horizon: string
  kind: AlertKind
  /** Percentage threshold (sentiment, target change or divergence), when the kind uses one. */
  threshold: number | null
  channels: { inApp: boolean; email: boolean; push: boolean }
  frequency: 'instant' | 'hourly' | 'daily'
  active: boolean
  createdAt: string
  lastTriggeredAt?: string | null
}

export interface ShareEvent {
  id: string
  kind: 'profile' | 'consensus' | 'achievement' | 'badge' | 'signature' | 'card_download'
  platform: string
  /** Trader id or asset symbol. */
  subject: string
  at: string
  /** Verification id of the card that was shared, if any. */
  verificationId?: string
}

export interface ReferralVisit {
  id: string
  source: 'profile' | 'consensus' | 'achievement' | 'badge' | 'qr'
  platform: string
  subject: string
  at: string
  converted: null | 'registration' | 'trader_subscription' | 'consensus_pro'
  revenue: number
}

export interface ConsensusConfig {
  monthlyPriceUsd: number
  /** Free visitors see the community (equal-weighted, all traders) consensus target on market cards. */
  publicCommunityTarget: boolean
  calculationEveryMin: number
}

export interface IssuedCard {
  verificationId: string
  kind: 'trader' | 'achievement' | 'consensus'
  subject: string
  createdAt: string
  /** Frozen statistics printed on the card (official values only). */
  payload: Record<string, string | number | null>
}

interface State {
  consensusPro: { active: boolean; since: string | null }
  consensusConfig: ConsensusConfig
  consensusAlerts: ConsensusAlert[]
  shareEvents: ShareEvent[]
  referrals: ReferralVisit[]
  issuedCards: IssuedCard[]
  achievements: Record<string, { at: string; verificationId: string }>
  userPredictions: Prediction[]
  livePredictions: Prediction[]
  /** Traders followed for free (unlimited). */
  follows: string[]
  /** Traders with an active paid subscription (premium access). */
  subscriptions: string[]
  subscriptionInfo: Record<string, SubscriptionInfo>
  pricing: PlatformPricing
  notifications: AppNotification[]
  settings: Settings
  reports: Report[]
  flags: ManipulationFlag[]
  suspended: string[]
  apiKeys: ApiKey[]
  stripeConnected: boolean
}

type Action =
  | { type: 'publish'; prediction: Prediction }
  | { type: 'live_prediction'; prediction: Prediction; notification: AppNotification }
  | { type: 'notify'; notification: AppNotification }
  | { type: 'follow'; traderId: string }
  | { type: 'unfollow'; traderId: string }
  | { type: 'subscribe'; traderId: string; priceUsd: number }
  | { type: 'cancel_subscription'; traderId: string }
  | { type: 'resume_subscription'; traderId: string }
  | { type: 'pricing'; patch: Partial<PlatformPricing> }
  | { type: 'read_all' }
  | { type: 'settings'; patch: Partial<Settings> }
  | { type: 'report'; report: Report }
  | { type: 'report_status'; id: string; status: Report['status'] }
  | { type: 'flag_status'; id: string; status: ManipulationFlag['status'] }
  | { type: 'suspend'; userId: string; suspended: boolean }
  | { type: 'api_key'; key: ApiKey }
  | { type: 'revoke_key'; id: string }
  | { type: 'stripe_connect' }
  | { type: 'consensus_pro'; active: boolean }
  | { type: 'consensus_config'; patch: Partial<ConsensusConfig> }
  | { type: 'alert_add'; alert: ConsensusAlert }
  | { type: 'alert_update'; id: string; patch: Partial<ConsensusAlert> }
  | { type: 'alert_remove'; id: string }
  | { type: 'share'; event: ShareEvent }
  | { type: 'referral'; visit: ReferralVisit }
  | { type: 'issue_card'; card: IssuedCard }
  | { type: 'achievement'; id: string; at: string; verificationId: string }

/** v2: free follows separated from paid subscriptions. */
export const STORAGE_KEY = 'polyalpha.state.v2'

const initialState: State = {
  consensusPro: { active: false, since: null },
  consensusConfig: { monthlyPriceUsd: 49, publicCommunityTarget: true, calculationEveryMin: 15 },
  consensusAlerts: [],
  shareEvents: [],
  referrals: [],
  issuedCards: [],
  achievements: {},
  userPredictions: [],
  livePredictions: [],
  follows: ['t-quantum7', 't-lea', 't-kenji', 't-daniel', 't-sigma'],
  subscriptions: ['t-quantum7'],
  subscriptionInfo: { 't-quantum7': { priceUsd: 39.99, since: '2026-11-02T10:00:00Z', renewsAt: '2027-01-02T10:00:00Z', cancelAtPeriodEnd: false } },
  pricing: DEFAULT_PRICING,
  notifications: [
    { id: 'n0', kind: 'system', title: 'Welcome to PolAlpha', body: 'Everything you see is simulated data while we connect live markets.', at: new Date().toISOString(), read: false },
  ],
  settings: { locale: 'fr-CA', push: false, notifyNew: true, notifyResults: true, notifyLevels: true, premiumEnabled: false, monthlyPrice: null },
  reports: SEED_REPORTS,
  flags: SEED_FLAGS,
  suspended: [],
  apiKeys: [{ id: 'k1', name: 'My research agent', prefix: 'pa_live_7Hq2', createdAt: '2026-10-02T10:00:00Z', revoked: false }],
  stripeConnected: false,
}

function reducer(s: State, a: Action): State {
  switch (a.type) {
    case 'publish':
      return { ...s, userPredictions: [a.prediction, ...s.userPredictions] }
    case 'live_prediction':
      return { ...s, livePredictions: [a.prediction, ...s.livePredictions].slice(0, 50), notifications: [a.notification, ...s.notifications].slice(0, 100) }
    case 'notify':
      return { ...s, notifications: [a.notification, ...s.notifications].slice(0, 100) }
    case 'follow':
      return s.follows.includes(a.traderId) ? s : { ...s, follows: [...s.follows, a.traderId] }
    case 'unfollow':
      // Unfollowing never touches a paid subscription.
      return { ...s, follows: s.follows.filter((x) => x !== a.traderId) }
    case 'subscribe': {
      const now = new Date()
      const renews = new Date(now)
      renews.setMonth(renews.getMonth() + 1)
      return {
        ...s,
        subscriptions: s.subscriptions.includes(a.traderId) ? s.subscriptions : [...s.subscriptions, a.traderId],
        // Subscribing also follows (free), so public activity shows in the Following feed.
        follows: s.follows.includes(a.traderId) ? s.follows : [...s.follows, a.traderId],
        subscriptionInfo: { ...s.subscriptionInfo, [a.traderId]: { priceUsd: a.priceUsd, since: now.toISOString(), renewsAt: renews.toISOString(), cancelAtPeriodEnd: false } },
      }
    }
    case 'cancel_subscription': {
      // Cancel at period end: premium access continues until renewsAt; following is unaffected.
      const info = s.subscriptionInfo[a.traderId]
      return info ? { ...s, subscriptionInfo: { ...s.subscriptionInfo, [a.traderId]: { ...info, cancelAtPeriodEnd: true } } } : s
    }
    case 'resume_subscription': {
      const info = s.subscriptionInfo[a.traderId]
      return info ? { ...s, subscriptionInfo: { ...s.subscriptionInfo, [a.traderId]: { ...info, cancelAtPeriodEnd: false } } } : s
    }
    case 'pricing':
      return { ...s, pricing: { ...s.pricing, ...a.patch } }
    case 'read_all':
      return { ...s, notifications: s.notifications.map((n) => ({ ...n, read: true })) }
    case 'settings':
      return { ...s, settings: { ...s.settings, ...a.patch } }
    case 'report':
      return { ...s, reports: [a.report, ...s.reports] }
    case 'report_status':
      return { ...s, reports: s.reports.map((r) => (r.id === a.id ? { ...r, status: a.status } : r)) }
    case 'flag_status':
      return { ...s, flags: s.flags.map((f) => (f.id === a.id ? { ...f, status: a.status } : f)) }
    case 'suspend':
      return { ...s, suspended: a.suspended ? [...s.suspended, a.userId] : s.suspended.filter((x) => x !== a.userId) }
    case 'api_key':
      return { ...s, apiKeys: [a.key, ...s.apiKeys] }
    case 'revoke_key':
      return { ...s, apiKeys: s.apiKeys.map((k) => (k.id === a.id ? { ...k, revoked: true } : k)) }
    case 'stripe_connect':
      return { ...s, stripeConnected: true }
    case 'consensus_pro':
      return { ...s, consensusPro: { active: a.active, since: a.active ? new Date().toISOString() : null } }
    case 'consensus_config':
      return { ...s, consensusConfig: { ...s.consensusConfig, ...a.patch } }
    case 'alert_add':
      return { ...s, consensusAlerts: [a.alert, ...s.consensusAlerts] }
    case 'alert_update':
      return { ...s, consensusAlerts: s.consensusAlerts.map((x) => (x.id === a.id ? { ...x, ...a.patch } : x)) }
    case 'alert_remove':
      return { ...s, consensusAlerts: s.consensusAlerts.filter((x) => x.id !== a.id) }
    case 'share':
      return { ...s, shareEvents: [a.event, ...s.shareEvents].slice(0, 500) }
    case 'referral':
      return { ...s, referrals: [a.visit, ...s.referrals].slice(0, 500) }
    case 'issue_card':
      return s.issuedCards.some((c) => c.verificationId === a.card.verificationId) ? s : { ...s, issuedCards: [a.card, ...s.issuedCards].slice(0, 200) }
    case 'achievement':
      return s.achievements[a.id] ? s : { ...s, achievements: { ...s.achievements, [a.id]: { at: a.at, verificationId: a.verificationId } } }
  }
}

function loadState(): State {
  try {
    const raw = typeof localStorage !== 'undefined' ? localStorage.getItem(STORAGE_KEY) : null
    if (!raw) return initialState
    const saved = JSON.parse(raw) as Partial<State>
    return { ...initialState, ...saved, livePredictions: [], settings: { ...initialState.settings, ...saved.settings }, pricing: { ...initialState.pricing, ...saved.pricing }, consensusConfig: { ...initialState.consensusConfig, ...saved.consensusConfig } }
  } catch {
    return initialState
  }
}

export async function sha256Hex(text: string): Promise<string> {
  const data = new TextEncoder().encode(text)
  const buf = await crypto.subtle.digest('SHA-256', data)
  return [...new Uint8Array(buf)].map((b) => b.toString(16).padStart(2, '0')).join('')
}

export interface PublishDraft {
  marketSymbol: string
  direction: Prediction['direction']
  mode: Prediction['mode']
  referencePrice: number
  targetPrice: number
  levels: Prediction['levels']
  targetLevel: Prediction['targetLevel']
  expiresAt: string
  timeframe: TimeframeId
  /** Visibility: public by default. Premium requires your premium subscription to be enabled. */
  premium?: boolean
}

interface Ctx {
  state: State
  dispatch: React.Dispatch<Action>
  allPredictions: Prediction[]
  publish: (draft: PublishDraft) => Promise<{ ok: true; prediction: Prediction } | { ok: false; errors: string[] }>
  toast: { message: string; id: number } | null
  showToast: (message: string) => void
}

const AppContext = createContext<Ctx | null>(null)

export function AppProvider({ children, disableRealtime = false }: { children: ReactNode; disableRealtime?: boolean }) {
  const [state, dispatch] = useReducer(reducer, undefined, loadState)
  const [toast, setToast] = useReducer((_: Ctx['toast'], t: Ctx['toast']) => t, null)
  const stateRef = useRef(state)
  useEffect(() => {
    stateRef.current = state
  }, [state])

  useEffect(() => {
    setLocale(state.settings.locale)
  }, [state.settings.locale])

  useEffect(() => {
    try {
      const { livePredictions: _omit, ...persist } = state
      void _omit
      localStorage.setItem(STORAGE_KEY, JSON.stringify(persist))
    } catch {
      /* storage unavailable */
    }
  }, [state])

  const showToast = useCallback((message: string) => {
    const id = Date.now()
    setToast({ message, id })
    setTimeout(() => setToast(null), 3500)
  }, [])

  // Simulated realtime: subscribed traders publish new predictions (stands in for Supabase Realtime).
  useEffect(() => {
    if (disableRealtime || import.meta.env?.VITEST) return
    const rand = mulberry32(Date.now() & 0xffff)
    const id = setInterval(() => {
      const subs = stateRef.current.follows
      if (!subs.length) return
      const trader = getTrader(subs[Math.floor(rand() * subs.length)])
      if (!trader) return
      const markets = MARKETS.filter((m) => trader.specialties.includes(m.assetClass))
      const m = markets[Math.floor(rand() * markets.length)]
      const ref = roundTo(getLivePrice(m.symbol), m.decimals)
      const dir = rand() < 0.5 ? 'BUY' : 'SELL'
      const move = m.annualVol * Math.sqrt(7 / 365) * (0.6 + rand())
      const now = Date.now()
      const p: Prediction = {
        id: `live-${now}`,
        authorId: trader.id,
        marketSymbol: m.symbol,
        direction: dir,
        mode: 'simple',
        referencePrice: ref,
        targetPrice: roundTo(dir === 'BUY' ? ref * (1 + move) : ref * (1 - move), m.decimals),
        levels: {},
        publishedAt: new Date(now).toISOString(),
        expiresAt: new Date(now + 7 * 86400000).toISOString(),
        timeframe: '7d',
        fingerprint: (now * 2654435761).toString(16).padStart(64, '0').slice(0, 64),
        premium: trader.premiumEnabled && rand() < 0.5,
      }
      // Free followers are notified of public predictions; premium details only reach subscribers.
      const canSee = !p.premium || stateRef.current.subscriptions.includes(trader.id)
      const n: AppNotification = {
        id: `n-${now}`,
        kind: 'new_prediction',
        title: canSee ? `${trader.displayName} · ${dir} ${m.name}` : `${trader.displayName} · 🔒 premium prediction on ${m.name}`,
        body: canSee ? `New 7-day prediction published` : 'Subscribe to see the direction and target',
        at: p.publishedAt,
        read: false,
        predictionId: p.id,
      }
      if (!stateRef.current.settings.notifyNew) return
      dispatch({ type: 'live_prediction', prediction: p, notification: n })
      showToast(`🔔 ${n.title}`)
      if (stateRef.current.settings.push && typeof Notification !== 'undefined' && Notification.permission === 'granted') {
        try {
          new Notification(`PolAlpha · ${n.title}`, { body: n.body })
        } catch {
          /* ignore */
        }
      }
    }, 45000)
    return () => clearInterval(id)
  }, [disableRealtime, showToast])

  const allPredictions = useMemo(
    () => [...state.userPredictions, ...state.livePredictions, ...getSeedPredictions()],
    [state.userPredictions, state.livePredictions],
  )

  const publish = useCallback<Ctx['publish']>(async (draft) => {
    const now = new Date()
    // Pro mode: the target is the selected level's value, synchronized at the last moment.
    const targetPrice = draft.mode === 'pro' && draft.targetLevel ? (draft.levels[draft.targetLevel] ?? NaN) : draft.targetPrice
    const input: PredictionInput = { ...draft, targetPrice, targetLevel: draft.mode === 'pro' ? draft.targetLevel : null }
    const result = validatePrediction(input, now)
    if (!result.ok) return { ok: false, errors: result.errors.map((e) => e.message) }
    const publishedAt = now.toISOString()
    const fingerprint = await sha256Hex(canonicalPayload({ ...input, authorId: CURRENT_USER_ID, publishedAt }))
    const prediction: Prediction = Object.freeze({
      ...draft,
      targetPrice,
      targetLevel: input.targetLevel,
      levels: Object.freeze({ ...draft.levels }),
      id: `me-${now.getTime()}`,
      authorId: CURRENT_USER_ID,
      publishedAt,
      fingerprint,
      // Public by default; premium only when your premium subscription is enabled.
      premium: !!draft.premium && stateRef.current.settings.premiumEnabled,
    }) as Prediction
    dispatch({ type: 'publish', prediction })
    return { ok: true, prediction }
  }, [])

  const value = useMemo(() => ({ state, dispatch, allPredictions, publish, toast, showToast }), [state, allPredictions, publish, toast, showToast])
  return <AppContext.Provider value={value}>{children}</AppContext.Provider>
}

export function useApp() {
  const ctx = useContext(AppContext)
  if (!ctx) throw new Error('useApp must be used inside <AppProvider>')
  return ctx
}

/** Re-renders the caller on every simulated live price tick. */
export function useLiveTick() {
  return useSyncExternalStore(subscribeLive, liveVersion, liveVersion)
}

export function useTraderPredictions(traderId: string) {
  const { allPredictions } = useApp()
  return useMemo(() => allPredictions.filter((p) => p.authorId === traderId), [allPredictions, traderId])
}

const statsCache = new Map<string, { len: number; stats: TraderStats }>()
export function getStatsFor(traderId: string, preds: Prediction[], cacheKey = ''): TraderStats {
  const key = `${traderId}|${cacheKey}`
  const hit = statsCache.get(key)
  if (hit && hit.len === preds.length) return hit.stats
  const stats = computeTraderStats(preds, (p) => evaluate(p))
  statsCache.set(key, { len: preds.length, stats })
  return stats
}

export function useTraderStats(traderId: string) {
  const preds = useTraderPredictions(traderId)
  return useMemo(() => getStatsFor(traderId, preds), [traderId, preds])
}

export interface LeaderboardRow {
  traderId: string
  rank: number
  stats: TraderStats
}

export type RankMetric = 'score' | 'technical' | 'direction' | 'target' | 'support' | 'resistance' | 'r1' | 'r2' | 'r3' | 's1' | 's2' | 's3'

export const RANK_METRICS: { id: RankMetric; label: string }[] = [
  { id: 'score', label: 'PolAlpha Score' },
  { id: 'technical', label: 'Technical Score' },
  { id: 'direction', label: 'Direction accuracy' },
  { id: 'target', label: 'Target achievement' },
  { id: 'support', label: 'Support accuracy' },
  { id: 'resistance', label: 'Resistance accuracy' },
  { id: 'r3', label: 'R3 accuracy' },
  { id: 'r2', label: 'R2 accuracy' },
  { id: 'r1', label: 'R1 accuracy' },
  { id: 's1', label: 'S1 accuracy' },
  { id: 's2', label: 'S2 accuracy' },
  { id: 's3', label: 'S3 accuracy' },
]

/** The value of a ranking metric: a score (0–100) or a rate (0–1); null when there is nothing to measure. */
export function metricValue(s: TraderStats, m: RankMetric): number | null {
  const t = s.technical
  switch (m) {
    case 'score': return s.breakdown.score
    case 'technical': return t.eligibleTests ? t.score : null
    case 'direction': return s.breakdown.resolved ? s.breakdown.directionRate : null
    case 'target': return s.breakdown.resolved ? s.breakdown.targetRate : null
    case 'support': return t.supportAccuracy
    case 'resistance': return t.resistanceAccuracy
    default: return t.perLevel.find((l) => l.key === m)?.accuracy ?? null
  }
}
/** Whether a trader's value for the metric is still provisional (small sample). */
export function metricProvisional(s: TraderStats, m: RankMetric): boolean {
  if (m === 'score' || m === 'direction' || m === 'target') return s.breakdown.provisional
  if (m === 'technical' || m === 'support' || m === 'resistance') return s.technical.provisional
  return (s.technical.perLevel.find((l) => l.key === m)?.validated ?? 0) + (s.technical.perLevel.find((l) => l.key === m)?.broken ?? 0) < 5
}

export function useLeaderboard(metric: RankMetric = 'score', filter: BoardFilter = {}): LeaderboardRow[] {
  const { allPredictions } = useApp()
  const fkey = JSON.stringify(filter)
  return useMemo(() => {
    const f: BoardFilter = JSON.parse(fkey)
    const filtered = fkey === '{}' ? allPredictions : filterPredictions(allPredictions, f)
    const ids = [...TRADERS.map((t) => t.id), CURRENT_USER_ID]
    const rows = ids.map((id) => ({ traderId: id, stats: getStatsFor(id, filtered.filter((p) => p.authorId === id), fkey) }))
    rows.sort((a, b) => {
      const va = metricValue(a.stats, metric)
      const vb = metricValue(b.stats, metric)
      if ((va == null) !== (vb == null)) return va == null ? 1 : -1
      const pa = metricProvisional(a.stats, metric)
      const pb = metricProvisional(b.stats, metric)
      if (pa !== pb) return pa ? 1 : -1
      return (vb ?? 0) - (va ?? 0)
    })
    return rows.map((r, i) => ({ ...r, rank: i + 1 }))
  }, [allPredictions, metric, fkey])
}

/** A trader's current offer and audience; your own comes from your settings. */
export function offerOf(trader: { id: string; premiumEnabled: boolean; monthlyPrice: number | null; followers: number; subscribers: number }, s: Pick<State, 'settings'>) {
  if (trader.id !== CURRENT_USER_ID) return { premiumEnabled: trader.premiumEnabled, monthlyPrice: trader.monthlyPrice, followers: trader.followers, subscribers: trader.subscribers }
  return { premiumEnabled: s.settings.premiumEnabled && s.settings.monthlyPrice != null, monthlyPrice: s.settings.monthlyPrice, followers: trader.followers, subscribers: s.settings.premiumEnabled ? trader.subscribers : 0 }
}
