import { useEffect, useState } from 'react'
import { formatInput, parseNumber } from '../lib/format'
import { cx } from './ui'

/**
 * Very large editable number. The user types freely; the value is parsed and
 * committed on blur or Enter, where the parent applies its own clamping rules.
 */
export function NumberField({ value, decimals, onCommit, label, size = 'xl', prefix, suffix, tone }: { value: number; decimals: number; onCommit: (n: number) => void; label: string; size?: 'lg' | 'xl'; prefix?: string; suffix?: React.ReactNode; tone?: 'buy' | 'sell' }) {
  const [draft, setDraft] = useState<string | null>(null)
  useEffect(() => setDraft(null), [value])
  const commit = () => {
    if (draft == null) return
    const n = parseNumber(draft)
    setDraft(null)
    if (n != null) onCommit(n)
  }
  return (
    <div className={cx('flex items-baseline gap-3 rounded-2xl border-2 bg-white px-4 transition-colors focus-within:border-ink', tone === 'buy' ? 'border-emerald-100' : tone === 'sell' ? 'border-red-100' : 'border-line', size === 'xl' ? 'py-3' : 'py-2')}>
      {prefix && <span className="text-2xl font-semibold text-muted">{prefix}</span>}
      <input
        aria-label={label}
        inputMode="decimal"
        className={cx('num min-w-0 flex-1 bg-transparent font-bold tracking-tight outline-none', size === 'xl' ? 'text-4xl sm:text-5xl' : 'text-2xl')}
        value={draft ?? formatInput(value, decimals)}
        onFocus={(e) => {
          setDraft(formatInput(value, decimals))
          requestAnimationFrame(() => e.target.select())
        }}
        onChange={(e) => setDraft(e.target.value)}
        onBlur={commit}
        onKeyDown={(e) => {
          if (e.key === 'Enter') (e.target as HTMLInputElement).blur()
          if (e.key === 'Escape') {
            setDraft(null)
            ;(e.target as HTMLInputElement).blur()
          }
        }}
      />
      {suffix}
    </div>
  )
}

export function Slider({ value, min, max, step, onChange, label, color = '#0b1220' }: { value: number; min: number; max: number; step: number; onChange: (n: number) => void; label: string; color?: string }) {
  const lo = Math.min(min, value)
  const hi = Math.max(max, value)
  const pct = hi > lo ? ((value - lo) / (hi - lo)) * 100 : 0
  return (
    <input
      type="range"
      aria-label={label}
      className="pa-range"
      min={lo}
      max={hi}
      step={step}
      value={value}
      onChange={(e) => onChange(Number(e.target.value))}
      style={{ ['--pct' as string]: `${pct}%`, ['--track-fill' as string]: color }}
    />
  )
}
