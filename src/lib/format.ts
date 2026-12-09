/**
 * Number formatting helpers. All amounts use thousands separators and
 * tabular digits. Locale is configurable (default fr-CA → "87 827,50 $").
 */
let currentLocale = 'fr-CA'

export const SUPPORTED_LOCALES = [
  { id: 'fr-CA', label: 'Français (87 827,50 $)' },
  { id: 'en-US', label: 'English ($87,827.50)' },
  { id: 'fr-FR', label: 'Français France (87 827,50 $)' },
] as const

export function setLocale(locale: string) {
  currentLocale = locale
}
export function getLocale() {
  return currentLocale
}

export function formatPrice(value: number, decimals = 2, currency = 'USD'): string {
  return new Intl.NumberFormat(currentLocale, {
    style: 'currency',
    currency,
    currencyDisplay: 'narrowSymbol',
    minimumFractionDigits: decimals,
    maximumFractionDigits: decimals,
  }).format(value)
}

export function formatNumber(value: number, decimals = 0): string {
  return new Intl.NumberFormat(currentLocale, {
    minimumFractionDigits: decimals,
    maximumFractionDigits: decimals,
  }).format(value)
}

/** Plain number for editable inputs, with grouping (e.g. "87 827,50"). */
export function formatInput(value: number, decimals = 2): string {
  return formatNumber(value, decimals)
}

/** Signed percentage from a fraction: 0.05 → "+5,00 %". */
export function formatPct(fraction: number, decimals = 2): string {
  const sign = fraction > 0 ? '+' : fraction < 0 ? '−' : ''
  const body = new Intl.NumberFormat(currentLocale, {
    style: 'percent',
    minimumFractionDigits: decimals,
    maximumFractionDigits: decimals,
  }).format(Math.abs(fraction))
  return sign + body
}

/**
 * Parses a number typed by a human in any common format:
 * "87 827,50", "87,827.50", "87827.5", "87.827,50", "1 234".
 */
export function parseNumber(raw: string): number | null {
  if (raw == null) return null
  let s = String(raw).replace(/[\s  $€£]/g, '').replace(/[−–]/g, '-')
  if (!s) return null
  const lastComma = s.lastIndexOf(',')
  const lastDot = s.lastIndexOf('.')
  if (lastComma > -1 && lastDot > -1) {
    // The later separator is the decimal separator.
    if (lastComma > lastDot) s = s.replace(/\./g, '').replace(',', '.')
    else s = s.replace(/,/g, '')
  } else if (lastComma > -1) {
    const parts = s.split(',')
    // "1,234,567" → thousands ; "87827,5" → decimal
    s = parts.length > 2 || (parts.length === 2 && parts[1].length === 3 && parts[0].length <= 3 && !/^0/.test(parts[0]))
      ? s.replace(/,/g, '')
      : s.replace(',', '.')
  } else if (lastDot > -1) {
    const parts = s.split('.')
    if (parts.length > 2) s = s.replace(/\./g, '')
  }
  if (!/^-?\d*\.?\d+$|^-?\d+\.?$/.test(s)) return null
  const n = Number(s)
  return Number.isFinite(n) ? n : null
}

export function formatCompact(value: number): string {
  return new Intl.NumberFormat(currentLocale, { notation: 'compact', maximumFractionDigits: 1 }).format(value)
}

export function formatDateTime(iso: string | number): string {
  return new Intl.DateTimeFormat(currentLocale, {
    dateStyle: 'medium',
    timeStyle: 'short',
  }).format(new Date(iso))
}

export function formatDate(iso: string | number): string {
  return new Intl.DateTimeFormat(currentLocale, { dateStyle: 'medium' }).format(new Date(iso))
}

export function formatDuration(ms: number): string {
  if (ms <= 0) return '0 min'
  const m = Math.floor(ms / 60000)
  const d = Math.floor(m / 1440)
  const h = Math.floor((m % 1440) / 60)
  const mm = m % 60
  if (d > 0) return `${d} d ${h} h`
  if (h > 0) return `${h} h ${mm} min`
  return `${mm} min`
}

export function timeAgo(iso: string | number, now = Date.now()): string {
  const diff = now - new Date(iso).getTime()
  const m = Math.round(diff / 60000)
  if (m < 1) return 'just now'
  if (m < 60) return `${m} min ago`
  const h = Math.round(m / 60)
  if (h < 24) return `${h} h ago`
  const d = Math.round(h / 24)
  return `${d} d ago`
}

/** Price step for a market, from its number of decimals. */
export const stepFor = (decimals: number) => Math.pow(10, -decimals)

export const roundTo = (value: number, decimals: number) => {
  const f = Math.pow(10, decimals)
  return Math.round(value * f) / f
}

/** Formats a price for a market: currency for USD-quoted assets, plain rate for forex pairs. */
export function formatMarketPrice(market: { unit: 'usd' | 'rate' | 'points'; decimals: number }, value: number): string {
  if (market.unit === 'usd') return formatPrice(value, market.decimals)
  if (market.unit === 'points') return `${formatNumber(value, market.decimals)} pts`
  return formatNumber(value, market.decimals)
}
