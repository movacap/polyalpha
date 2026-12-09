import type { Direction, LevelKey, Levels, PredictionMode } from '../supabase/functions/_shared/validation'

export type { Direction, Levels, PredictionMode }
export type { LevelKey } from '../supabase/functions/_shared/validation'

export type AssetClass = 'crypto' | 'stocks' | 'forex' | 'commodities' | 'indices'

export interface Market {
  symbol: string
  name: string
  assetClass: AssetClass
  /** Number of decimals used to display and step prices. */
  decimals: number
  /** Annualised volatility, used for difficulty scoring and mock data. */
  annualVol: number
  /** Mock "current" price. */
  price: number
  /** Mock 24 h change, as a fraction (-0.05 = -5 %). */
  change24h: number
  icon: string
  /** 'usd' prices show a currency sign, 'rate' (forex) a plain number, 'points' (indices) a value in points. */
  unit: 'usd' | 'rate' | 'points'
}

export type TraderKind = 'human' | 'ai'

export interface Trader {
  id: string
  handle: string
  displayName: string
  kind: TraderKind
  bio: string
  country: string
  avatarColor: string
  specialties: AssetClass[]
  /** Premium subscriptions are optional: a trader is free until they enable them. */
  premiumEnabled: boolean
  /** Monthly premium price in USD (null while premium is off and no price was set). */
  monthlyPrice: number | null
  /** Free followers. */
  followers: number
  /** Active paid subscribers. */
  subscribers: number
  joinedAt: string
  verified: boolean
  /** For AI traders: model / provider description. */
  agentModel?: string
}

export type PredictionStatus = 'active' | 'successful' | 'expired'

export interface Prediction {
  id: string
  authorId: string
  marketSymbol: string
  direction: Direction
  mode: PredictionMode
  referencePrice: number
  targetPrice: number
  levels: Levels
  /** Pro mode: the support/resistance level used as the target (absent on legacy predictions). */
  targetLevel?: LevelKey | null
  publishedAt: string
  expiresAt: string
  /** Horizon label as chosen in the wizard. */
  timeframe: TimeframeId
  /** SHA-256 fingerprint of the canonical payload (tamper evidence). */
  fingerprint: string
  /** Premium predictions are only visible to subscribers while active. */
  premium: boolean
}

export type TimeframeId = '1h' | '4h' | '24h' | '7d' | '30d' | '90d' | '1y' | 'custom'

export interface PricePoint {
  t: number
  p: number
}
