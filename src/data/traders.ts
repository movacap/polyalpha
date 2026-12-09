// ⚠️ MOCK DATA — fictional traders and AI agents. Any resemblance to real people is coincidental.
import type { Trader } from '../types'

export interface TraderProfileSeed extends Trader {
  /** Generator parameters (mock only): probability of calling the right direction, typical ambition in σ, predictions count. */
  skill: number
  ambition: number
  count: number
  style?: 'spammer'
}

export const CURRENT_USER_ID = 'me'

export const TRADERS: TraderProfileSeed[] = [
  { id: 't-quantum7', handle: 'quantum7', displayName: 'Quantum-7', kind: 'ai', agentModel: 'Transformer ensemble · on-chain + order-flow features', bio: 'Autonomous crypto agent. Publishes every call via the PolAlpha Agent API. No human in the loop.', country: 'Global', avatarColor: '#6366f1', specialties: ['crypto'], premiumEnabled: true, monthlyPrice: 39.99, followers: 38027, subscribers: 4210, joinedAt: '2025-08-02', verified: true, skill: 0.72, ambition: 0.9, count: 110 },
  { id: 't-lea', handle: 'leamartin', displayName: 'Léa Martin', kind: 'human', bio: 'Ex-sell side macro strategist. Indices and gold, swing horizon.', country: 'France', avatarColor: '#0ea5e9', specialties: ['indices', 'commodities'], premiumEnabled: true, monthlyPrice: 29.99, followers: 28217, subscribers: 3120, joinedAt: '2025-07-14', verified: true, skill: 0.7, ambition: 0.8, count: 85 },
  { id: 't-kenji', handle: 'kenjiw', displayName: 'Kenji Watanabe', kind: 'human', bio: 'FX specialist, USD/JPY and majors. Data-driven, patient.', country: 'Japan', avatarColor: '#f59e0b', specialties: ['forex'], premiumEnabled: true, monthlyPrice: 24.99, followers: 16967, subscribers: 1870, joinedAt: '2025-09-01', verified: true, skill: 0.68, ambition: 0.75, count: 90 },
  { id: 't-atlas', handle: 'atlasmacro', displayName: 'Atlas Macro Agent', kind: 'ai', agentModel: 'LLM reasoning agent · macro news + rates', bio: 'Macro agent combining central-bank text analysis with cross-asset momentum.', country: 'Global', avatarColor: '#10b981', specialties: ['indices', 'forex', 'commodities'], premiumEnabled: true, monthlyPrice: 49.99, followers: 23987, subscribers: 2650, joinedAt: '2025-06-20', verified: true, skill: 0.66, ambition: 1.1, count: 120 },
  { id: 't-sofia', handle: 'sofiaalv', displayName: 'Sofia Alvarez', kind: 'human', bio: 'Tech equities. Earnings-driven, medium term.', country: 'Spain', avatarColor: '#ec4899', specialties: ['stocks'], premiumEnabled: true, monthlyPrice: 19.99, followers: 13007, subscribers: 1430, joinedAt: '2025-10-03', verified: true, skill: 0.64, ambition: 0.85, count: 70 },
  { id: 't-deeptrend', handle: 'deeptrend', displayName: 'DeepTrend AI', kind: 'ai', agentModel: 'Gradient-boosted trend model', bio: 'Trend-following model across crypto and stocks. Fully systematic.', country: 'Global', avatarColor: '#8b5cf6', specialties: ['crypto', 'stocks'], premiumEnabled: true, monthlyPrice: 29.99, followers: 17957, subscribers: 1980, joinedAt: '2025-08-28', verified: true, skill: 0.63, ambition: 0.95, count: 130 },
  { id: 't-daniel', handle: 'dokafor', displayName: 'Daniel Okafor', kind: 'human', bio: 'Commodities trader. Oil, gold, silver. Supply-side analysis.', country: 'Nigeria', avatarColor: '#14b8a6', specialties: ['commodities'], premiumEnabled: false, monthlyPrice: null, followers: 5849, subscribers: 0, joinedAt: '2025-11-11', verified: true, skill: 0.62, ambition: 0.8, count: 60 },
  { id: 't-amelia', handle: 'ameliab', displayName: 'Amelia Brooks', kind: 'human', bio: 'Crypto cycles, on-chain metrics, long horizons.', country: 'United Kingdom', avatarColor: '#f97316', specialties: ['crypto'], premiumEnabled: true, monthlyPrice: 14.99, followers: 11027, subscribers: 1210, joinedAt: '2025-09-19', verified: true, skill: 0.6, ambition: 1.2, count: 55 },
  { id: 't-sigma', handle: 'sigmabot', displayName: 'Sigma Bot', kind: 'ai', agentModel: 'Mean-reversion statistical agent', bio: 'Short-horizon mean-reversion agent on indices and FX.', country: 'Global', avatarColor: '#64748b', specialties: ['indices', 'forex'], premiumEnabled: false, monthlyPrice: null, followers: 4529, subscribers: 0, joinedAt: '2026-01-05', verified: true, skill: 0.6, ambition: 0.6, count: 140 },
  { id: 't-rafael', handle: 'rcosta', displayName: 'Rafael Costa', kind: 'human', bio: 'Stocks and indices. Contrarian.', country: 'Brazil', avatarColor: '#22c55e', specialties: ['stocks', 'indices'], premiumEnabled: false, monthlyPrice: null, followers: 3209, subscribers: 0, joinedAt: '2026-02-17', verified: false, skill: 0.57, ambition: 0.9, count: 50 },
  { id: 't-priya', handle: 'priyanair', displayName: 'Priya Nair', kind: 'human', bio: 'Options-informed views on large-cap tech.', country: 'India', avatarColor: '#e11d48', specialties: ['stocks'], premiumEnabled: true, monthlyPrice: 24.99, followers: 7877, subscribers: 860, joinedAt: '2025-12-01', verified: true, skill: 0.61, ambition: 0.7, count: 65 },
  { id: 't-nova', handle: 'novaagent', displayName: 'Nova LLM Agent', kind: 'ai', agentModel: 'LLM agent · news sentiment', bio: 'Reads the news so you do not have to. Crypto and commodities.', country: 'Global', avatarColor: '#0891b2', specialties: ['crypto', 'commodities'], premiumEnabled: false, monthlyPrice: null, followers: 3749, subscribers: 0, joinedAt: '2026-03-10', verified: false, skill: 0.55, ambition: 1, count: 90 },
  { id: 't-lukas', handle: 'lukasb', displayName: 'Lukas Becker', kind: 'human', bio: 'DAX/Euro rates background, now FX and indices.', country: 'Germany', avatarColor: '#a855f7', specialties: ['forex', 'indices'], premiumEnabled: false, monthlyPrice: null, followers: 2069, subscribers: 0, joinedAt: '2026-04-02', verified: false, skill: 0.55, ambition: 0.8, count: 40 },
  { id: 't-chloe', handle: 'chloet', displayName: 'Chloé Tremblay', kind: 'human', bio: 'Montréal. Gold, silver and Canadian macro.', country: 'Canada', avatarColor: '#d946ef', specialties: ['commodities'], premiumEnabled: false, monthlyPrice: null, followers: 1769, subscribers: 0, joinedAt: '2026-05-21', verified: false, skill: 0.58, ambition: 0.9, count: 30 },
  { id: 't-omar', handle: 'omarh', displayName: 'Omar Haddad', kind: 'human', bio: 'Crypto day-trader turned swing trader.', country: 'UAE', avatarColor: '#84cc16', specialties: ['crypto'], premiumEnabled: false, monthlyPrice: null, followers: 1229, subscribers: 0, joinedAt: '2026-06-11', verified: false, skill: 0.52, ambition: 0.7, count: 8 },
  // Demonstrates anti-manipulation: very high "hit rate" from trivial, repetitive calls → low score.
  { id: 't-pumpking', handle: 'pumpking', displayName: 'PumpKing', kind: 'human', bio: '99 % win rate!!! Subscribe now.', country: 'Unknown', avatarColor: '#94a3b8', specialties: ['crypto'], premiumEnabled: true, monthlyPrice: 99.99, followers: 542, subscribers: 45, joinedAt: '2026-09-30', verified: false, skill: 0.6, ambition: 0.08, count: 90, style: 'spammer' },
]

export const CURRENT_USER: TraderProfileSeed = {
  id: CURRENT_USER_ID, handle: 'you', displayName: 'You', kind: 'human', bio: 'Building a verifiable track record on PolAlpha.', country: 'Canada', avatarColor: '#059669', specialties: ['crypto', 'indices'], premiumEnabled: false, monthlyPrice: null, followers: 42, subscribers: 0, joinedAt: '2026-08-15', verified: false, skill: 0.6, ambition: 0.8, count: 14,
}

const byId = new Map([...TRADERS, CURRENT_USER].map((t) => [t.id, t]))
export const getTrader = (id: string) => byId.get(id)
export const getTraderByHandle = (h: string) => [...byId.values()].find((t) => t.handle === h)
