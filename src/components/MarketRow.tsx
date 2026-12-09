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
      <span className="flex h-11 w-11 shrink-0 items-center justify-center rounded-2xl bg-canvas text-sm font-black">{market.icon || market.symbol[0]}</span>
      <div className="min-w-0 flex-1 text-left">
        <div className="truncate font-semibold">{market.name}</div>
        <div className="text-xs text-muted">{market.symbol}</div>
      </div>
      <span className="hidden min-[420px]:block"><Sparkline series={spark} width={64} height={28} /></span>
      <div className="shrink-0 text-right">
        <div className="num text-lg font-bold leading-tight">{formatMarketPrice(market, getLivePrice(market.symbol))}</div>
        <Pct value={getLiveChange(market.symbol)} className="text-sm" />
      </div>
    </>
  )
  if (!onClick) return <div className="flex items-center gap-3 py-3">{body}</div>
  return (
    <button type="button" onClick={onClick} aria-pressed={selected} className={`flex w-full items-center gap-3 rounded-2xl border bg-white px-3 py-3 transition-colors ${selected ? 'border-ink' : 'border-line hover:bg-gray-50'}`}>
      {body}
    </button>
  )
}
