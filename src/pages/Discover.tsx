import { useMemo, useState } from 'react'
import { TraderPredictionCard, isLockedFor } from '../components/TraderPredictionCard'
import { Empty, MockBadge, PageHeader } from '../components/ui'
import { ASSET_CLASSES, MARKETS } from '../data/markets'
import { DEFAULT_FILTER, discoverPredictions, type DiscoveryFilter } from '../lib/discovery'
import { TIMEFRAMES } from '../lib/timeframes'
import { useApp, useLeaderboard } from '../store/AppStore'
import { SelectField } from './Traders'

const PAGE = 20

export default function Discover() {
  const { state, allPredictions } = useApp()
  const board = useLeaderboard()
  const [f, setF] = useState<DiscoveryFilter>(DEFAULT_FILTER)
  const [limit, setLimit] = useState(PAGE)
  const set = <K extends keyof DiscoveryFilter>(k: K, v: DiscoveryFilter[K]) => { setF({ ...f, [k]: v }); setLimit(PAGE) }
  const rows = useMemo(() => new Map(board.map((r) => [r.traderId, r])), [board])
  const list = useMemo(() => discoverPredictions(allPredictions, board, f, (p) => isLockedFor(p, state.subscriptions)), [allPredictions, board, f, state.subscriptions])
  return (
    <div className="px-2 pt-4">
      <PageHeader back="/" title="Predictions" subtitle={<span className="flex items-center gap-2">{list.length} predictions <MockBadge className="px-2 py-0.5 text-[11px]" /></span>} />
      <div className="grid grid-cols-2 gap-3">
        <SelectField label="Sort by" value={f.sort} onChange={(v) => set('sort', v as DiscoveryFilter['sort'])}>
          <option value="top">Top ranked</option>
          <option value="latest">Latest</option>
        </SelectField>
        <SelectField label="Traders" value={f.kind} onChange={(v) => set('kind', v as DiscoveryFilter['kind'])}>
          <option value="all">All traders</option>
          <option value="human">Human</option>
          <option value="ai">AI</option>
        </SelectField>
        <SelectField label="Asset" value={f.asset} onChange={(v) => set('asset', v)}>
          <option value="">All assets</option>
          {MARKETS.map((m) => <option key={m.symbol} value={m.symbol}>{m.name}</option>)}
        </SelectField>
        <SelectField label="Category" value={f.category} onChange={(v) => set('category', v as DiscoveryFilter['category'])}>
          <option value="">All markets</option>
          {ASSET_CLASSES.map((a) => <option key={a.id} value={a.id}>{a.label}</option>)}
        </SelectField>
        <SelectField label="Timeframe" value={f.timeframe} onChange={(v) => set('timeframe', v as DiscoveryFilter['timeframe'])}>
          <option value="">All</option>
          {TIMEFRAMES.map((t) => <option key={t.id} value={t.id}>{t.label}</option>)}
        </SelectField>
        <SelectField label="Direction" value={f.direction} onChange={(v) => set('direction', v as DiscoveryFilter['direction'])}>
          <option value="">All</option>
          <option value="BUY">BUY</option>
          <option value="SELL">SELL</option>
        </SelectField>
        <SelectField label="Access" value={f.access} onChange={(v) => set('access', v as DiscoveryFilter['access'])}>
          <option value="all">All</option>
          <option value="public">Public</option>
          <option value="premium">Premium</option>
        </SelectField>
        <SelectField label="Status" value={f.status} onChange={(v) => set('status', v as DiscoveryFilter['status'])}>
          <option value="active">Active</option>
          <option value="resolved">Resolved</option>
          <option value="all">All</option>
        </SelectField>
      </div>
      {f.direction && <p className="mt-3 text-sm text-muted">Locked premium predictions are not included when filtering by direction.</p>}
      <div className="mt-6 space-y-6">
        {list.slice(0, limit).map((p) => <TraderPredictionCard key={p.id} prediction={p} row={rows.get(p.authorId)} />)}
        {list.length === 0 && <Empty title="No prediction matches these filters" />}
      </div>
      {list.length > limit && (
        <button type="button" onClick={() => setLimit(limit + PAGE)} className="mt-6 flex h-[62px] w-full items-center justify-center rounded-2xl bg-card text-lg font-semibold">Show more</button>
      )}
    </div>
  )
}
