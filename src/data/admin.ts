// ⚠️ MOCK DATA — admin dashboard fixtures (reports, manipulation alerts, revenue history, users).
import { mulberry32 } from '../lib/rng'

export type ReportStatus = 'open' | 'resolved' | 'dismissed'
export interface Report {
  id: string
  targetType: 'prediction' | 'trader'
  targetId: string
  reason: string
  reporter: string
  createdAt: string
  status: ReportStatus
}

export type FlagKind = 'trivial_predictions' | 'duplicate_cluster' | 'multi_account' | 'wash_subscriptions' | 'api_burst'
export interface ManipulationFlag {
  id: string
  traderId: string
  kind: FlagKind
  severity: 'low' | 'medium' | 'high'
  detail: string
  detectedAt: string
  status: 'open' | 'confirmed' | 'cleared'
}

export const FLAG_LABELS: Record<FlagKind, string> = {
  trivial_predictions: 'Trivial predictions',
  duplicate_cluster: 'Repetitive / duplicate predictions',
  multi_account: 'Multiple accounts',
  wash_subscriptions: 'Self / wash subscriptions',
  api_burst: 'API burst publishing',
}

const iso = (daysAgo: number) => new Date(Date.now() - daysAgo * 86400000).toISOString()

export const SEED_REPORTS: Report[] = [
  { id: 'r1', targetType: 'trader', targetId: 't-pumpking', reason: 'Misleading "99 % win rate" claim in bio', reporter: '@marco_r', createdAt: iso(0.3), status: 'open' },
  { id: 'r2', targetType: 'prediction', targetId: 't-nova-3', reason: 'Looks copied from another trader', reporter: '@jlee', createdAt: iso(1.2), status: 'open' },
  { id: 'r3', targetType: 'trader', targetId: 't-omar', reason: 'Promoting external paid group in bio', reporter: '@anna.k', createdAt: iso(2.5), status: 'open' },
  { id: 'r4', targetType: 'prediction', targetId: 't-rafael-2', reason: 'Spam', reporter: '@trader99', createdAt: iso(5), status: 'dismissed' },
  { id: 'r5', targetType: 'trader', targetId: 't-lukas', reason: 'Impersonation', reporter: '@fx_guy', createdAt: iso(9), status: 'resolved' },
]

export const SEED_FLAGS: ManipulationFlag[] = [
  { id: 'f1', traderId: 't-pumpking', kind: 'trivial_predictions', severity: 'high', detail: '84 of 90 predictions have difficulty z < 0.25 (target within normal noise). Excluded from score.', detectedAt: iso(0.5), status: 'open' },
  { id: 'f2', traderId: 't-pumpking', kind: 'duplicate_cluster', severity: 'medium', detail: '31 overlapping BTC BUY predictions with near-identical targets. Weight divided by cluster size.', detectedAt: iso(0.5), status: 'open' },
  { id: 'f3', traderId: 't-pumpking', kind: 'wash_subscriptions', severity: 'medium', detail: '12 subscribers share the same payment fingerprint.', detectedAt: iso(1), status: 'open' },
  { id: 'f4', traderId: 't-nova', kind: 'api_burst', severity: 'low', detail: '18 predictions published within 60 seconds via API. Rate limit applied.', detectedAt: iso(3), status: 'cleared' },
  { id: 'f5', traderId: 't-omar', kind: 'multi_account', severity: 'medium', detail: '2 accounts from the same device publish opposite calls on BTC.', detectedAt: iso(4), status: 'open' },
]

export const REVENUE_HISTORY = (() => {
  const r = mulberry32(7)
  const out: { month: string; gross: number; subscriptions: number }[] = []
  let subs = 4200
  const now = new Date()
  for (let i = 11; i >= 0; i--) {
    const d = new Date(Date.UTC(now.getUTCFullYear(), now.getUTCMonth() - i, 1))
    subs = Math.round(subs * (1.08 + r() * 0.1))
    out.push({ month: d.toISOString().slice(0, 7), subscriptions: subs, gross: Math.round(subs * (24 + r() * 3)) })
  }
  return out
})()

export interface AdminUser {
  id: string
  handle: string
  role: 'subscriber' | 'trader' | 'ai_agent' | 'admin'
  country: string
  joinedAt: string
  status: 'active' | 'suspended'
}

const FIRST = ['alex', 'marie', 'john', 'yuki', 'carla', 'ivan', 'nora', 'sam', 'leo', 'ines', 'max', 'zoe']
export const SEED_SUBSCRIBERS: AdminUser[] = Array.from({ length: 24 }, (_, i) => ({
  id: `u-${i}`,
  handle: `${FIRST[i % FIRST.length]}${100 + i * 7}`,
  role: 'subscriber' as const,
  country: ['Canada', 'France', 'USA', 'Japan', 'Germany', 'Brazil'][i % 6],
  joinedAt: iso(3 + i * 9).slice(0, 10),
  status: 'active' as const,
}))
