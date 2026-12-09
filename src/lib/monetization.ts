/**
 * Free follow + optional premium subscription rules (shared by the UI and
 * mirrored server-side in the follows/premium migration and Stripe functions).
 *
 * - Following is always free and unlimited.
 * - A trader is free until they enable premium; no price is ever assigned automatically.
 * - Paid subscriptions: minimum and platform commission are admin-configurable.
 * - Trader share = price × (1 − commission), before payment processing fees and taxes.
 */
export interface PlatformPricing {
  minPriceUsd: number
  recommendedPriceUsd: number
  /** PolAlpha commission, in percent of the subscription price. */
  platformFeePct: number
}

export const DEFAULT_PRICING: PlatformPricing = { minPriceUsd: 9.99, recommendedPriceUsd: 19.99, platformFeePct: 20 }
export const MAX_PRICE_USD = 999

const usd = new Intl.NumberFormat('en-US', { style: 'currency', currency: 'USD', minimumFractionDigits: 2, maximumFractionDigits: 2 })
/** Subscription prices are always shown in USD: "$19.99". */
export const formatUsd = (n: number) => usd.format(n)

export interface PremiumOffer {
  enabled: boolean
  priceUsd: number | null
}

export const isPremium = (o: { premiumEnabled: boolean; monthlyPrice: number | null }) => o.premiumEnabled && o.monthlyPrice != null

/** "Free" or "Premium from $19.99/mo". */
export function offerLabel(o: { premiumEnabled: boolean; monthlyPrice: number | null }) {
  return isPremium(o) ? `Premium from ${formatUsd(o.monthlyPrice!)}/mo` : 'Free'
}

export function validatePrice(priceUsd: number, pricing: PlatformPricing): string | null {
  if (!Number.isFinite(priceUsd)) return 'Enter a price in USD'
  if (priceUsd < pricing.minPriceUsd) return `The minimum is ${formatUsd(pricing.minPriceUsd)}/month`
  if (priceUsd > MAX_PRICE_USD) return `The maximum is ${formatUsd(MAX_PRICE_USD)}/month`
  if (Math.round(priceUsd * 100) !== priceUsd * 100 && Math.abs(Math.round(priceUsd * 100) - priceUsd * 100) > 1e-6) return 'Use at most two decimals'
  return null
}

/** Monthly economics for a trader (amounts in USD, rounded to cents). */
export function earnings(subscribers: number, priceUsd: number | null, pricing: PlatformPricing, followers = 0) {
  const price = priceUsd ?? 0
  const gross = Math.round(subscribers * price * 100) / 100
  const commission = Math.round(gross * pricing.platformFeePct) / 100
  const net = Math.round((gross - commission) * 100) / 100
  return { gross, commission, net, conversion: followers > 0 ? subscribers / followers : null }
}
