import type { ButtonHTMLAttributes, ReactNode } from 'react'
import { Link, useNavigate } from 'react-router-dom'
import { MOCK_LABEL } from '../data/mockNotice'
import { formatPct } from '../lib/format'
import type { PredictionStatus } from '../types'

export const cx = (...xs: (string | false | null | undefined)[]) => xs.filter(Boolean).join(' ')

type Variant = 'primary' | 'buy' | 'sell' | 'secondary' | 'ghost' | 'danger'
const variants: Record<Variant, string> = {
  primary: 'bg-ink text-white hover:bg-black active:bg-black disabled:bg-gray-300',
  buy: 'bg-buy text-white hover:bg-buy-strong disabled:bg-gray-300',
  sell: 'bg-sell text-white hover:bg-sell-strong disabled:bg-gray-300',
  secondary: 'bg-white text-ink border border-line hover:bg-gray-50 disabled:text-gray-400',
  ghost: 'bg-transparent text-ink hover:bg-gray-100',
  danger: 'bg-white text-sell border border-red-200 hover:bg-sell-soft',
}

export function Button({ variant = 'primary', size = 'md', className, ...rest }: ButtonHTMLAttributes<HTMLButtonElement> & { variant?: Variant; size?: 'sm' | 'md' | 'xl' }) {
  const sizes = { sm: 'h-10 px-4 text-sm rounded-xl', md: 'h-12 px-5 text-base rounded-2xl', xl: 'min-h-[76px] px-6 text-xl rounded-3xl w-full' }
  return <button className={cx('inline-flex items-center justify-center gap-2 font-semibold transition-colors disabled:cursor-not-allowed', variants[variant], sizes[size], className)} {...rest} />
}

export function Card({ children, className, as: As = 'div' }: { children: ReactNode; className?: string; as?: 'div' | 'section' | 'li' }) {
  return <As className={cx('bg-white rounded-3xl border border-line', className)}>{children}</As>
}

export function MockBadge({ className }: { className?: string }) {
  return (
    <span title="Phase 1: every figure is simulated until live data is connected" className={cx('inline-flex items-center gap-1 rounded-full bg-amber-50 border border-amber-200 px-2.5 py-1 text-[11px] font-semibold uppercase tracking-wide text-amber-700', className)}>
      <span aria-hidden className="h-1.5 w-1.5 rounded-full bg-amber-500" /> {MOCK_LABEL}
    </span>
  )
}

export function Pct({ value, className }: { value: number; className?: string }) {
  return <span className={cx('num font-semibold', value > 0 ? 'text-buy' : value < 0 ? 'text-sell' : 'text-muted', className)}>{formatPct(value)}</span>
}

/** Very large price with its percentage on the same line. */
export function BigPrice({ price, pct, size = 'xl' }: { price: string; pct?: number; size?: 'lg' | 'xl' | '2xl' }) {
  const s = { lg: 'text-3xl', xl: 'text-[clamp(1.9rem,9vw,3rem)]', '2xl': 'text-[clamp(2.1rem,10vw,3.75rem)]' }[size]
  return (
    <div className="flex items-baseline gap-3">
      <span className={cx('num whitespace-nowrap font-bold tracking-tight', s)}>{price}</span>
      {pct != null && <Pct value={pct} className="whitespace-nowrap text-lg" />}
    </div>
  )
}

export function DirectionPill({ direction, className }: { direction: 'BUY' | 'SELL'; className?: string }) {
  return (
    <span className={cx('inline-flex items-center rounded-full px-2.5 py-0.5 text-xs font-bold tracking-wide', direction === 'BUY' ? 'bg-buy-soft text-buy' : 'bg-sell-soft text-sell', className)}>
      {direction === 'BUY' ? '▲ BUY' : '▼ SELL'}
    </span>
  )
}

export function StatusBadge({ status }: { status: PredictionStatus }) {
  const map = {
    active: 'bg-blue-50 text-blue-700 border-blue-100',
    successful: 'bg-buy-soft text-buy border-emerald-100',
    expired: 'bg-gray-100 text-gray-600 border-gray-200',
  }
  const label = { active: 'Active', successful: 'Successful', expired: 'Expired' }[status]
  return <span className={cx('inline-flex items-center rounded-full border px-2.5 py-0.5 text-xs font-semibold', map[status])}>{label}</span>
}

export function Avatar({ name, color, size = 44, ai }: { name: string; color: string; size?: number; ai?: boolean }) {
  const initials = name.split(/\s|-/).filter(Boolean).slice(0, 2).map((w) => w[0]).join('').toUpperCase()
  return (
    <span className="relative inline-flex shrink-0 items-center justify-center rounded-full font-bold text-white" style={{ width: size, height: size, background: color, fontSize: size * 0.36 }}>
      {initials}
      {ai && <span className="absolute -bottom-1 -right-1 rounded-full bg-white px-1 text-[9px] font-black text-indigo-600 border border-indigo-100 leading-4">AI</span>}
    </span>
  )
}

export function Chip({ active, children, onClick }: { active?: boolean; children: ReactNode; onClick?: () => void }) {
  return (
    <button type="button" onClick={onClick} aria-pressed={active} className={cx('h-10 shrink-0 rounded-full px-4 text-sm font-semibold border transition-colors', active ? 'bg-ink text-white border-ink' : 'bg-white text-ink border-line hover:bg-gray-50')}>
      {children}
    </button>
  )
}

export function Segmented<T extends string>({ value, options, onChange, label }: { value: T; options: { id: T; label: string }[]; onChange: (v: T) => void; label: string }) {
  return (
    <div role="radiogroup" aria-label={label} className="grid rounded-2xl bg-gray-100 p-1" style={{ gridTemplateColumns: `repeat(${options.length}, minmax(0, 1fr))` }}>
      {options.map((o) => (
        <button key={o.id} type="button" role="radio" aria-checked={value === o.id} onClick={() => onChange(o.id)} className={cx('h-11 rounded-xl text-sm font-semibold transition-colors', value === o.id ? 'bg-white shadow-sm text-ink' : 'text-muted')}>
          {o.label}
        </button>
      ))}
    </div>
  )
}

export function Stat({ label, value, sub }: { label: string; value: ReactNode; sub?: ReactNode }) {
  return (
    <div className="rounded-2xl border border-line bg-white px-4 py-3">
      <div className="text-xs font-medium text-muted">{label}</div>
      <div className="num mt-1 text-2xl font-bold">{value}</div>
      {sub && <div className="text-xs text-muted mt-0.5">{sub}</div>}
    </div>
  )
}

export function Toggle({ checked, onChange, label }: { checked: boolean; onChange: (v: boolean) => void; label: string }) {
  return (
    <button type="button" role="switch" aria-checked={checked} aria-label={label} onClick={() => onChange(!checked)} className={cx('relative h-7 w-12 shrink-0 rounded-full transition-colors', checked ? 'bg-buy' : 'bg-gray-300')}>
      <span className={cx('absolute top-0.5 h-6 w-6 rounded-full bg-white shadow transition-all', checked ? 'left-[22px]' : 'left-0.5')} />
    </button>
  )
}

export function ProgressBar({ value, tone = 'buy' }: { value: number; tone?: 'buy' | 'sell' }) {
  const v = Math.max(-1, Math.min(1, value))
  return (
    <div className="relative h-2.5 w-full overflow-hidden rounded-full bg-gray-100" role="progressbar" aria-valuemin={-100} aria-valuemax={100} aria-valuenow={Math.round(v * 100)}>
      {v >= 0 ? (
        <div className={cx('h-full rounded-full', tone === 'buy' ? 'bg-buy' : 'bg-sell')} style={{ width: `${v * 100}%` }} />
      ) : (
        <div className="h-full rounded-full bg-gray-400" style={{ width: `${-v * 100}%` }} />
      )}
    </div>
  )
}

export function SectionTitle({ children, action }: { children: ReactNode; action?: ReactNode }) {
  return (
    <div className="mb-3 mt-8 flex items-center justify-between">
      <h2 className="text-lg font-bold tracking-tight">{children}</h2>
      {action}
    </div>
  )
}

export function PageHeader({ title, back, right, subtitle }: { title: ReactNode; back?: string | true; right?: ReactNode; subtitle?: ReactNode }) {
  const navigate = useNavigate()
  return (
    <header className="sticky top-0 z-20 -mx-4 mb-4 bg-canvas/90 px-4 pb-3 pt-4 backdrop-blur">
      <div className="flex items-center gap-3">
        {back === true ? (
          <button type="button" onClick={() => navigate(-1)} aria-label="Back" className="flex h-11 w-11 shrink-0 items-center justify-center rounded-full bg-white border border-line text-xl">‹</button>
        ) : back ? (
          <Link to={back} aria-label="Back" className="flex h-11 w-11 shrink-0 items-center justify-center rounded-full bg-white border border-line text-xl">‹</Link>
        ) : null}
        <div className="min-w-0 flex-1">
          <h1 className="truncate text-2xl font-bold tracking-tight">{title}</h1>
          {subtitle && <div className="text-sm text-muted">{subtitle}</div>}
        </div>
        {right}
      </div>
    </header>
  )
}

export function Empty({ title, children }: { title: string; children?: ReactNode }) {
  return (
    <Card className="p-8 text-center">
      <div className="text-lg font-semibold">{title}</div>
      {children && <div className="mt-2 text-sm text-muted">{children}</div>}
    </Card>
  )
}
