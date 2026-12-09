import { formatNumber } from '../lib/format'

/** Large semi-circular gauge for the PolyAlpha Score (0–100). */
export function ScoreGauge({ score, provisional, size = 280, label = 'PolyAlpha Score' }: { score: number; provisional?: boolean; size?: number; label?: string }) {
  const s = Math.max(0, Math.min(100, score))
  const r = 100
  const cx = 120
  const cy = 120
  const start = Math.PI
  const angle = start - (s / 100) * Math.PI
  const x = cx + r * Math.cos(angle)
  const y = cy - r * Math.sin(angle)
  const arc = `M ${cx - r} ${cy} A ${r} ${r} 0 0 1 ${cx + r} ${cy}`
  const length = Math.PI * r
  const tone = s >= 70 ? '#059669' : s >= 50 ? '#10b981' : s >= 35 ? '#f59e0b' : '#dc2626'
  return (
    <figure className="flex flex-col items-center" aria-label={`${label}: ${formatNumber(s, 1)} out of 100`}>
      <svg viewBox="0 0 240 140" width={size} height={size * (140 / 240)} role="img">
        <defs>
          <linearGradient id="pa-gauge" x1="0" x2="1" y1="0" y2="0">
            <stop offset="0%" stopColor="#fecaca" />
            <stop offset="45%" stopColor="#fde68a" />
            <stop offset="100%" stopColor="#a7f3d0" />
          </linearGradient>
        </defs>
        <path d={arc} fill="none" stroke="url(#pa-gauge)" strokeWidth="18" strokeLinecap="round" opacity="0.55" />
        <path d={arc} fill="none" stroke={tone} strokeWidth="18" strokeLinecap="round" strokeDasharray={`${(s / 100) * length} ${length}`} />
        <circle cx={x} cy={y} r="11" fill="#fff" stroke={tone} strokeWidth="5" />
        <text x={cx} y={cy - 18} textAnchor="middle" className="num" style={{ fontSize: 50, fontWeight: 800, fill: '#0b1220' }}>
          {formatNumber(s, 1)}
        </text>
        <text x={cx} y={cy + 4} textAnchor="middle" style={{ fontSize: 12, fill: '#6b7280', fontWeight: 600 }}>
          / 100
        </text>
        <text x={cx - r} y={cy + 20} textAnchor="middle" style={{ fontSize: 10, fill: '#9ca3af' }}>0</text>
        <text x={cx + r} y={cy + 20} textAnchor="middle" style={{ fontSize: 10, fill: '#9ca3af' }}>100</text>
      </svg>
      <figcaption className="-mt-1 text-sm font-semibold text-muted">
        {label}
        {provisional && <span className="ml-2 rounded-full bg-amber-50 px-2 py-0.5 text-[11px] font-semibold text-amber-700">Provisional</span>}
      </figcaption>
    </figure>
  )
}
