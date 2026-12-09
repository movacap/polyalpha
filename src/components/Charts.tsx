import type { PricePoint } from '../types'

export interface ChartLine {
  value: number
  label: string
  color: string
  dashed?: boolean
}

/** Lightweight SVG price chart with horizontal reference lines (target, S/R…). */
export function PriceChart({ series, lines = [], height = 220, color = '#0b1220', markers = [] }: { series: PricePoint[]; lines?: ChartLine[]; height?: number; color?: string; markers?: { t: number; label: string }[] }) {
  const W = 600
  const H = height
  const padR = 74
  if (series.length < 2) return <div style={{ height }} className="flex items-center justify-center text-sm text-muted">Not enough data yet</div>
  const values = [...series.map((p) => p.p), ...lines.map((l) => l.value)]
  let min = Math.min(...values)
  let max = Math.max(...values)
  const pad = (max - min) * 0.08 || max * 0.01
  min -= pad
  max += pad
  const t0 = series[0].t
  const t1 = series[series.length - 1].t
  const X = (t: number) => ((t - t0) / (t1 - t0 || 1)) * (W - padR)
  const Y = (v: number) => H - ((v - min) / (max - min)) * H
  const d = series.map((p, i) => `${i ? 'L' : 'M'}${X(p.t).toFixed(1)},${Y(p.p).toFixed(1)}`).join(' ')
  const area = `${d} L${X(t1).toFixed(1)},${H} L0,${H} Z`
  return (
    <svg viewBox={`0 0 ${W} ${H}`} width="100%" height={H} preserveAspectRatio="none" role="img" aria-label="Price chart">
      <defs>
        <linearGradient id="pa-area" x1="0" x2="0" y1="0" y2="1">
          <stop offset="0%" stopColor={color} stopOpacity="0.10" />
          <stop offset="100%" stopColor={color} stopOpacity="0" />
        </linearGradient>
      </defs>
      <path d={area} fill="url(#pa-area)" />
      {lines.map((l) => (
        <g key={l.label}>
          <line x1="0" x2={W - padR + 4} y1={Y(l.value)} y2={Y(l.value)} stroke={l.color} strokeWidth="1.5" strokeDasharray={l.dashed ? '5 5' : undefined} vectorEffect="non-scaling-stroke" />
          <text x={W - padR + 8} y={Y(l.value) + 4} style={{ fontSize: 12, fontWeight: 700, fill: l.color }}>{l.label}</text>
        </g>
      ))}
      {markers.map((m) => (
        <line key={m.label} x1={X(m.t)} x2={X(m.t)} y1="0" y2={H} stroke="#9ca3af" strokeDasharray="2 4" vectorEffect="non-scaling-stroke" />
      ))}
      <path d={d} fill="none" stroke={color} strokeWidth="2.2" strokeLinejoin="round" vectorEffect="non-scaling-stroke" />
      <circle cx={X(t1)} cy={Y(series[series.length - 1].p)} r="4" fill={color} />
    </svg>
  )
}

export function Sparkline({ series, width = 96, height = 36, color }: { series: number[]; width?: number; height?: number; color?: string }) {
  if (series.length < 2) return null
  const min = Math.min(...series)
  const max = Math.max(...series)
  const up = series[series.length - 1] >= series[0]
  const c = color ?? (up ? '#059669' : '#dc2626')
  const d = series.map((v, i) => `${i ? 'L' : 'M'}${((i / (series.length - 1)) * width).toFixed(1)},${(height - ((v - min) / (max - min || 1)) * height).toFixed(1)}`).join(' ')
  return (
    <svg width={width} height={height} viewBox={`0 0 ${width} ${height}`} aria-hidden>
      <path d={d} fill="none" stroke={c} strokeWidth="2" strokeLinejoin="round" />
    </svg>
  )
}

/** Simple vertical bar chart (score history, revenue…). */
export function Bars({ data, height = 140, format = (v: number) => String(v), color = '#059669' }: { data: { label: string; value: number }[]; height?: number; format?: (v: number) => string; color?: string }) {
  const max = Math.max(1, ...data.map((d) => d.value))
  return (
    <div className="flex items-end gap-1.5" style={{ height }}>
      {data.map((d) => (
        <div key={d.label} className="group flex flex-1 flex-col items-center justify-end gap-1" title={`${d.label}: ${format(d.value)}`}>
          <div className="w-full rounded-t-md transition-opacity group-hover:opacity-80" style={{ height: `${(d.value / max) * (height - 22)}px`, background: color, minHeight: 2 }} />
          <div className="text-xs text-muted">{d.label.slice(5)}</div>
        </div>
      ))}
    </div>
  )
}

export function RateBar({ label, count, direction, target }: { label: string; count: number; direction: number; target: number }) {
  return (
    <div className="py-4">
      <div className="mb-2 flex items-baseline justify-between">
        <span className="text-lg font-semibold">{label}</span>
        <span className="text-sm text-muted num">{count} resolved</span>
      </div>
      <div className="grid grid-cols-[96px_1fr_64px] items-center gap-3 text-sm">
        <span className="text-muted">Direction</span>
        <div className="h-2.5 rounded-full bg-gray-200"><div className="h-2.5 rounded-full bg-buy" style={{ width: `${direction * 100}%` }} /></div>
        <span className="num text-right text-base font-semibold">{Math.round(direction * 100)} %</span>
        <span className="text-muted">Target hit</span>
        <div className="h-2.5 rounded-full bg-gray-200"><div className="h-2.5 rounded-full bg-gray-500" style={{ width: `${target * 100}%` }} /></div>
        <span className="num text-right text-base font-semibold">{Math.round(target * 100)} %</span>
      </div>
    </div>
  )
}
