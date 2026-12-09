import { Link } from 'react-router-dom'
import { GROUP_LABEL, HORIZON_LABEL, HORIZON_LONG, type ConfidenceLevel, type ConsensusHorizon, type ConsensusMode, type TraderGroup } from '../../supabase/functions/_shared/consensus'
import { CONSENSUS_HORIZONS, TRADER_GROUPS } from '../lib/consensus'
import { isFreeQuery } from '../lib/consensusAccess'
import { formatNumber } from '../lib/format'
import { cx } from './ui'

export const pct0 = (v: number) => `${formatNumber(v * 100, 0)} %`
export const signedPct = (v: number, d = 2) => `${v >= 0 ? '+' : '−'}${formatNumber(Math.abs(v) * 100, d)} %`

export const CONFIDENCE_LABEL: Record<ConfidenceLevel, string> = { insufficient: 'Insufficient data', low: 'Low', moderate: 'Moderate', high: 'High', very_high: 'Very High' }

export function SentimentBar({ bullish, height = 'h-3' }: { bullish: number; height?: string }) {
  return (
    <div className={cx('flex w-full overflow-hidden rounded-full', height)} role="img" aria-label={`${pct0(bullish)} BUY, ${pct0(1 - bullish)} SELL`}>
      <div className="h-full bg-buy" style={{ width: `${bullish * 100}%` }} />
      <div className="h-full bg-sell" style={{ width: `${(1 - bullish) * 100}%` }} />
    </div>
  )
}

export function HorizonPicker({ value, onChange }: { value: ConsensusHorizon; onChange: (h: ConsensusHorizon) => void }) {
  return (
    <div className="-mx-4 flex gap-1.5 overflow-x-auto px-4 pb-1" role="radiogroup" aria-label="Prediction timeframe">
      {CONSENSUS_HORIZONS.map((h) => (
        <button key={h} type="button" role="radio" aria-checked={value === h} aria-label={HORIZON_LONG[h]} onClick={() => onChange(h)} className={cx('h-11 min-w-[52px] shrink-0 rounded-full px-4 text-base font-bold', value === h ? 'bg-ink text-white' : 'bg-card text-ink')}>
          {HORIZON_LABEL[h]}
        </button>
      ))}
    </div>
  )
}

export function GroupPicker({ group, mode, pro, onGroup, onMode }: { group: TraderGroup; mode: ConsensusMode; pro: boolean; onGroup: (g: TraderGroup) => void; onMode: (m: ConsensusMode) => void }) {
  return (
    <div className="grid grid-cols-2 gap-3">
      <label className="block min-w-0 rounded-3xl bg-card p-2">
        <span className="block px-2 pb-1 text-sm font-medium text-muted">Trader group</span>
        <select aria-label="Trader group" value={group} onChange={(e) => onGroup(e.target.value as TraderGroup)} className="h-12 w-full rounded-2xl bg-white px-3 text-base font-semibold outline-none">
          {TRADER_GROUPS.map((g) => <option key={g} value={g}>{GROUP_LABEL[g]}{!pro && !isFreeQuery(g, 'community') ? ' · Pro' : ''}</option>)}
        </select>
      </label>
      <label className="block min-w-0 rounded-3xl bg-card p-2">
        <span className="block px-2 pb-1 text-sm font-medium text-muted">Weighting</span>
        <select aria-label="Weighting" value={mode} onChange={(e) => onMode(e.target.value as ConsensusMode)} className="h-12 w-full rounded-2xl bg-white px-3 text-base font-semibold outline-none">
          <option value="community">Community</option>
          <option value="weighted">Weighted{pro ? '' : ' · Pro'}</option>
        </select>
      </label>
    </div>
  )
}

export function ProLock({ title = 'Consensus Pro', body, compact }: { title?: string; body: string; compact?: boolean }) {
  return (
    <div className={cx('rounded-2xl bg-white text-center', compact ? 'px-4 py-3' : 'px-5 py-6')} data-testid="pro-lock">
      <div className="text-lg font-bold">🔒 {title}</div>
      <p className="mt-1 text-base text-muted">{body}</p>
      <Link to="/consensus-pro" className="mt-3 inline-flex h-12 items-center rounded-full bg-buy px-6 text-base font-bold text-white">Unlock Consensus Pro</Link>
    </div>
  )
}

/** Small consensus sparkline (bullish share over time), 0–100 % scale with a 50 % guide. */
export function SentimentSpark({ values, width = 120, height = 40 }: { values: (number | null)[]; width?: number; height?: number }) {
  const pts = values.map((v, i) => (v == null ? null : [(i / Math.max(1, values.length - 1)) * width, height - v * height] as const))
  const d = pts.reduce((acc, p) => (p ? `${acc}${acc ? 'L' : 'M'}${p[0].toFixed(1)},${p[1].toFixed(1)} ` : acc), '')
  const last = values.filter((v): v is number => v != null).at(-1)
  return (
    <svg width={width} height={height} viewBox={`0 0 ${width} ${height}`} aria-hidden>
      <line x1="0" x2={width} y1={height / 2} y2={height / 2} stroke="#e5e7eb" strokeDasharray="3 3" />
      <path d={d} fill="none" stroke={last != null && last >= 0.5 ? '#059669' : '#dc2626'} strokeWidth="2.2" strokeLinejoin="round" />
    </svg>
  )
}

/** Multi-line evolution chart (values 0–1 unless a custom domain is given). */
export function EvolutionChart({ series, labels, domain, format, height = 180 }: { series: { name: string; color: string; values: (number | null)[]; dashed?: boolean }[]; labels: string[]; domain?: [number, number]; format?: (v: number) => string; height?: number }) {
  const W = 600
  const pad = { t: 10, b: 24, l: 6, r: 6 }
  const all = series.flatMap((s) => s.values.filter((v): v is number => v != null))
  const [lo, hi] = domain ?? (all.length ? [Math.min(...all), Math.max(...all)] : [0, 1])
  const span = hi - lo || 1
  const n = Math.max(...series.map((s) => s.values.length))
  const X = (i: number) => pad.l + (i / Math.max(1, n - 1)) * (W - pad.l - pad.r)
  const Y = (v: number) => pad.t + (1 - (v - lo) / span) * (height - pad.t - pad.b)
  return (
    <div>
      <svg viewBox={`0 0 ${W} ${height}`} width="100%" height={height} preserveAspectRatio="none" role="img" aria-label={series.map((s) => s.name).join(', ')}>
        {[0, 0.5, 1].map((g) => <line key={g} x1={pad.l} x2={W - pad.r} y1={Y(lo + g * span)} y2={Y(lo + g * span)} stroke="#eef0f2" vectorEffect="non-scaling-stroke" />)}
        {series.map((s) => {
          let d = ''
          s.values.forEach((v, i) => { if (v != null) d += `${d ? 'L' : 'M'}${X(i).toFixed(1)},${Y(v).toFixed(1)} ` })
          return <path key={s.name} d={d} fill="none" stroke={s.color} strokeWidth="3" strokeDasharray={s.dashed ? '6 5' : undefined} strokeLinejoin="round" vectorEffect="non-scaling-stroke" />
        })}
      </svg>
      <div className="mt-1 flex justify-between text-xs text-muted"><span>{labels[0]}</span><span>{format ? `${format(lo)} – ${format(hi)}` : ''}</span><span>{labels[labels.length - 1]}</span></div>
      <div className="mt-2 flex flex-wrap gap-x-4 gap-y-1 text-sm font-semibold">
        {series.map((s) => <span key={s.name} className="flex items-center gap-2"><span className="h-1.5 w-5 rounded-full" style={{ background: s.color }} />{s.name}</span>)}
      </div>
    </div>
  )
}
