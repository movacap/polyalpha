import { useMemo, useState } from 'react'
import { TraderRow } from '../components/TraderRow'
import { Chip, Empty, MockBadge, PageHeader, Segmented } from '../components/ui'
import { getTrader } from '../data/traders'
import { useLeaderboard } from '../store/AppStore'
import type { AssetClass, TraderKind } from '../types'

const FILTERS: { id: AssetClass | TraderKind; label: string }[] = [
  { id: 'crypto', label: 'Crypto' },
  { id: 'stocks', label: 'Stocks' },
  { id: 'forex', label: 'Forex' },
  { id: 'commodities', label: 'Commodities' },
  { id: 'indices', label: 'Indices' },
  { id: 'human', label: 'Human Traders' },
  { id: 'ai', label: 'AI Traders' },
]

type Sort = 'score' | 'subscribers' | 'price'

export default function Traders() {
  const board = useLeaderboard()
  const [active, setActive] = useState<string[]>([])
  const [q, setQ] = useState('')
  const [sort, setSort] = useState<Sort>('score')
  const toggle = (id: string) => setActive((a) => (a.includes(id) ? a.filter((x) => x !== id) : [...a, id]))

  const rows = useMemo(() => {
    const assets = active.filter((a) => !['human', 'ai'].includes(a))
    const kinds = active.filter((a) => ['human', 'ai'].includes(a))
    const out = board.filter((r) => {
      const t = getTrader(r.traderId)!
      if (t.id === 'me') return false
      if (assets.length && !assets.some((a) => t.specialties.includes(a as AssetClass))) return false
      if (kinds.length && !kinds.includes(t.kind)) return false
      if (q && !(t.displayName + t.handle).toLowerCase().includes(q.toLowerCase())) return false
      return true
    })
    if (sort === 'subscribers') out.sort((a, b) => getTrader(b.traderId)!.subscribers - getTrader(a.traderId)!.subscribers)
    if (sort === 'price') out.sort((a, b) => getTrader(a.traderId)!.monthlyPrice - getTrader(b.traderId)!.monthlyPrice)
    return out
  }, [board, active, q, sort])

  return (
    <div>
      <PageHeader title="Traders" subtitle="Global leaderboard · ranked by PolyAlpha Score" right={<MockBadge />} />
      <input aria-label="Search traders" placeholder="Search traders or AI agents" value={q} onChange={(e) => setQ(e.target.value)} className="h-14 w-full rounded-2xl border-2 border-card bg-card px-5 text-lg outline-none focus:border-ink focus:bg-white" />
      <div className="-mx-4 mt-3 flex gap-2 overflow-x-auto px-4 pb-1" role="group" aria-label="Filters">
        {FILTERS.map((f) => (
          <Chip key={f.id} active={active.includes(f.id)} onClick={() => toggle(f.id)}>{f.label}</Chip>
        ))}
      </div>
      <div className="mt-3">
        <Segmented label="Sort" value={sort} onChange={setSort} options={[{ id: 'score', label: 'Score' }, { id: 'subscribers', label: 'Subscribers' }, { id: 'price', label: 'Price' }]} />
      </div>
      <div className="mt-5 space-y-3">
        {rows.map((r) => <TraderRow key={r.traderId} trader={getTrader(r.traderId)!} stats={r.stats} rank={r.rank} />)}
        {rows.length === 0 && <Empty title="No trader matches these filters" />}
      </div>
      <p className="mt-6 text-center text-sm text-muted">Traders with fewer than 10 scored predictions are ranked after established traders (provisional score).</p>
    </div>
  )
}
