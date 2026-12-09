import { Link } from 'react-router-dom'
import { formatNumber, formatPrice } from '../lib/format'
import type { TraderStats } from '../lib/stats'
import type { Trader } from '../types'
import { Avatar, cx } from './ui'

export function TraderRow({ trader, stats, rank }: { trader: Trader; stats: TraderStats; rank: number }) {
  const b = stats.breakdown
  return (
    <Link to={`/t/${trader.handle}`} className="flex items-center gap-2.5 rounded-3xl bg-card p-3 transition-colors hover:bg-gray-200" data-testid="trader-row">
      <span className={cx('num w-6 text-center text-lg font-bold', rank <= 3 ? 'text-ink' : 'text-muted')}>{rank}</span>
      <Avatar name={trader.displayName} color={trader.avatarColor} ai={trader.kind === 'ai'} />
      <div className="min-w-0 flex-1">
        <div className="flex items-center gap-1.5">
          <span className="truncate text-lg font-semibold">{trader.displayName}</span>
          {trader.verified && <span title="Verified" className="text-buy">✓</span>}
        </div>
        <div className="truncate text-sm text-muted">
          <span className="num">{Math.round(b.directionRate * 100)} %</span> direction · <span className="num">{b.resolved}</span> resolved · <span className="num">{formatNumber(trader.subscribers)}</span> subs
        </div>
      </div>
      <div className="shrink-0 rounded-2xl bg-white px-3 py-2 text-right">
        <div className="num text-[26px] font-bold leading-none">{formatNumber(b.score, 1)}</div>
        <div className="mt-1 text-sm text-muted num">{formatPrice(trader.monthlyPrice, 0)}/mo</div>
      </div>
    </Link>
  )
}
