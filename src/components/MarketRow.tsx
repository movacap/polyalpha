import { getSeries } from '../data/prices'
import { getLiveChange, getLivePrice } from '../data/prices'
import { formatMarketPrice } from '../lib/format'
import { useLiveTick } from '../store/AppStore'
import type { Market } from '../types'
import { Sparkline } from './Charts'
import { Pct } from './ui'

export function MarketRow({ market, onClick, selected }: { market: Market; onClick?: () => void; selected?: boolean }) {
  useLiveTick()
  const s = getSeries(market.symbol)
  const spark = s.slice(-48).map((p) => p.p)
  const body = (
    <>
      <span className="flex h-12 w-12 shrink-0 items-center justify-center rounded-2xl bg-white text-sm font-black">{market.icon || market.symbol[0]}</span>
      <div className="min-w-0 flex-1 text-left">
        <div className="truncate text-lg font-semibold">{market.name}</div>
        <div className="text-sm text-muted">{market.symbol}</div>
      </div>
      <span className="hidden min-[420px]:block"><Sparkline series={spark} width={64} height={28} /></span>
      <div className="shrink-0 text-right">
        <div className="num text-xl font-bold leading-tight">{formatMarketPrice(market, getLivePrice(market.symbol))}</div>
        <Pct value={getLiveChange(market.symbol)} className="text-base" />
      </div>
    </>
  )
  if (!onClick) return <div className="flex items-center gap-3 py-4">{body}</div>
  return (
    <button type="button" onClick={onClick} aria-pressed={selected} className={`flex w-full items-center gap-3 rounded-3xl border-2 bg-card px-4 py-4 transition-colors ${selected ? 'border-ink' : 'border-card hover:bg-gray-200'}`}>
      {body}
    </button>
  )
}
