import { useMemo, useState } from 'react'
import { Link } from 'react-router-dom'
import { TraderRow } from '../components/TraderRow'
import { Chip, Empty, MockBadge, PageHeader } from '../components/ui'
import { ASSET_CLASSES, MARKETS } from '../data/markets'
import { getTrader } from '../data/traders'
import { HORIZON_BUCKETS, type BoardFilter, type Period } from '../lib/stats'
import { RANK_METRICS, useLeaderboard, type RankMetric } from '../store/AppStore'
import type { AssetClass, TraderKind } from '../types'

const KINDS: { id: TraderKind; label: string }[] = [
  { id: 'human', label: 'Human Traders' },
  { id: 'ai', label: 'AI Traders' },
]
const PERIODS: { id: Period; label: string }[] = [
  { id: 'all', label: 'All time' },
  { id: '30d', label: 'Last 30 days' },
  { id: '90d', label: 'Last 90 days' },
  { id: '1y', label: 'Last 12 months' },
]

export function SelectField({ label, value, onChange, children }: { label: string; value: string; onChange: (v: string) => void; children: React.ReactNode }) {
  return (
    <label className="block min-w-0 rounded-3xl bg-card p-2">
      <span className="block px-2 pb-1 text-sm font-medium text-muted">{label}</span>
      <select aria-label={label} value={value} onChange={(e) => onChange(e.target.value)} className="h-12 w-full truncate rounded-2xl bg-white px-3 text-base font-semibold outline-none focus:ring-2 focus:ring-ink">
        {children}
      </select>
    </label>
  )
}

export default function Traders() {
  const [metric, setMetric] = useState<RankMetric>('score')
  const [market, setMarket] = useState('')
  const [assetClass, setAssetClass] = useState('')
  const [horizon, setHorizon] = useState('')
  const [period, setPeriod] = useState<Period>('all')
  const filter = useMemo<BoardFilter>(() => {
    const f: BoardFilter = {}
    if (market) f.market = market
    if (assetClass) f.assetClass = assetClass as AssetClass
    if (horizon) f.horizon = horizon
    if (period !== 'all') f.period = period
    return f
  }, [market, assetClass, horizon, period])
  const filtered = Object.keys(filter).length > 0
  const board = useLeaderboard(metric, filter)
  const [kinds, setKinds] = useState<TraderKind[]>([])
  const [q, setQ] = useState('')
  const toggle = (id: TraderKind) => setKinds((a) => (a.includes(id) ? a.filter((x) => x !== id) : [...a, id]))

  const rows = useMemo(() => {
    let rank = 0
    return board
      .filter((r) => {
        const t = getTrader(r.traderId)!
        if (t.id === 'me') return false
        if (filtered && r.stats.total === 0) return false
        if (kinds.length && !kinds.includes(t.kind)) return false
        if (q && !(t.displayName + t.handle).toLowerCase().includes(q.toLowerCase())) return false
        return true
      })
      .map((r) => ({ ...r, rank: ++rank }))
  }, [board, kinds, q, filtered])

  const markets = assetClass ? MARKETS.filter((m) => m.assetClass === assetClass) : MARKETS

  return (
    <div>
      <PageHeader title="Traders" subtitle={`Global leaderboard · ranked by ${RANK_METRICS.find((m) => m.id === metric)!.label}`} right={<MockBadge />} />
      <input aria-label="Search traders" placeholder="Search traders or AI agents" value={q} onChange={(e) => setQ(e.target.value)} className="h-14 w-full rounded-2xl border-2 border-card bg-card px-5 text-lg outline-none focus:border-ink focus:bg-white" />

      <div className="mt-3">
        <SelectField label="Rank by" value={metric} onChange={(v) => setMetric(v as RankMetric)}>
          {RANK_METRICS.map((m) => <option key={m.id} value={m.id}>{m.label}</option>)}
        </SelectField>
      </div>
      <div className="mt-3 grid grid-cols-2 gap-3" role="group" aria-label="Filters">
        <SelectField label="Asset" value={market} onChange={setMarket}>
          <option value="">All assets</option>
          {markets.map((m) => <option key={m.symbol} value={m.symbol}>{m.symbol} · {m.name}</option>)}
        </SelectField>
        <SelectField label="Category" value={assetClass} onChange={(v) => { setAssetClass(v); setMarket('') }}>
          <option value="">All categories</option>
          {ASSET_CLASSES.map((a) => <option key={a.id} value={a.id}>{a.label}</option>)}
        </SelectField>
        <SelectField label="Timeframe" value={horizon} onChange={setHorizon}>
          <option value="">All timeframes</option>
          {HORIZON_BUCKETS.map((h) => <option key={h} value={h}>{h}</option>)}
        </SelectField>
        <SelectField label="Period" value={period} onChange={(v) => setPeriod(v as Period)}>
          {PERIODS.map((p) => <option key={p.id} value={p.id}>{p.label}</option>)}
        </SelectField>
      </div>
      <div className="-mx-4 mt-3 flex gap-2 overflow-x-auto px-4 pb-1">
        {KINDS.map((f) => <Chip key={f.id} active={kinds.includes(f.id)} onClick={() => toggle(f.id)}>{f.label}</Chip>)}
        <Link to="/compare" className="ml-auto flex h-11 shrink-0 items-center rounded-full bg-buy-soft px-5 text-sm font-semibold text-buy">Compare</Link>
      </div>

      <div className="mt-5 space-y-3">
        {rows.map((r) => <TraderRow key={r.traderId} trader={getTrader(r.traderId)!} stats={r.stats} rank={r.rank} metric={metric} />)}
        {rows.length === 0 && <Empty title="No trader matches these filters" />}
      </div>
      <p className="mt-6 text-center text-sm text-muted">Provisional values (small samples) are ranked after established ones. Technical metrics use eligible, resolved level tests only.</p>
    </div>
  )
}
