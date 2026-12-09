import type { TimeframeId } from '../types'

const H = 3600 * 1000
export const TIMEFRAMES: { id: TimeframeId; label: string; short: string; ms: number | null }[] = [
  { id: '1h', label: '1 hour', short: '1H', ms: H },
  { id: '4h', label: '4 hours', short: '4H', ms: 4 * H },
  { id: '24h', label: '24 hours', short: '24H', ms: 24 * H },
  { id: '7d', label: '7 days', short: '7D', ms: 7 * 24 * H },
  { id: '30d', label: '30 days', short: '30D', ms: 30 * 24 * H },
  { id: '90d', label: '90 days', short: '90D', ms: 90 * 24 * H },
  { id: '1y', label: '1 year', short: '1Y', ms: 365 * 24 * H },
  { id: 'custom', label: 'Custom date', short: 'Custom', ms: null },
]

export const timeframeLabel = (id: TimeframeId) => TIMEFRAMES.find((t) => t.id === id)?.short ?? id

/** Horizon bucket used for "performance by timeframe". */
export function horizonBucket(ms: number): string {
  if (ms <= 4 * H) return '≤ 4H'
  if (ms <= 24 * H) return '24H'
  if (ms <= 7 * 24 * H) return '7D'
  if (ms <= 30 * 24 * H) return '30D'
  if (ms <= 90 * 24 * H) return '90D'
  return '1Y'
}

/** Locked prediction horizon shown on the detail page, e.g. { short: '7D', long: '7 days' }. */
export function timeframeDisplay(id: TimeframeId, publishedAt: string, expiresAt: string): { short: string; long: string } {
  const preset = TIMEFRAMES.find((t) => t.id === id)
  if (preset && preset.ms != null) return { short: preset.short, long: preset.label }
  const ms = Math.max(0, Date.parse(expiresAt) - Date.parse(publishedAt))
  const days = Math.round(ms / (24 * H))
  if (ms >= 2 * 24 * H) return { short: `${days}D`, long: `${days} days` }
  const hours = Math.max(1, Math.round(ms / H))
  return { short: `${hours}H`, long: hours === 1 ? '1 hour' : `${hours} hours` }
}
