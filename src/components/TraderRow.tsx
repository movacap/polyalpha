import { Link } from 'react-router-dom'
import { formatNumber, formatPrice } from '../lib/format'
import type { TraderStats } from '../lib/stats'
import type { Trader } from '../types'
import { Avatar, cx } from './ui'

export function TraderRow({ trader, stats, rank }: { trader: Trader; stats: TraderStats; rank: number }) {
  const b = stats.breakdown
  return (
    <Link to={`/t/${trader.handle}`} className="flex items-center gap-3 rounded-3xl border border-line bg-white p-3 pr-4 transition-colors hover:bg-gray-50" data-testid="trader-row">
      <span className={cx('num w-7 text-center text-sm font-bold', rank <= 3 ? 'text-ink' : 'text-muted')}>{rank}</span>
      <Avatar name={trader.displayName} color={trader.avatarColor} ai={trader.kind === 'ai'} />
      <div className="min-w-0 flex-1">
        <div className="flex items-center gap-1.5">
          <span className="truncate font-semibold">{trader.displayName}</span>
          {trader.verified && <span title="Verified" className="text-buy">✓</span>}
        </div>
        <div className="truncate text-xs text-muted">
          <span className="num">{Math.round(b.directionRate * 100)} %</span> direction · <span className="num">{b.resolved}</span> resolved · <span className="num">{formatNumber(trader.subscribers)}</span> subs
        </div>
      </div>
      <div className="text-right">
        <div className="num text-2xl font-bold leading-none">{formatNumber(b.score, 1)}</div>
        <div className="mt-1 text-xs text-muted num">{formatPrice(trader.monthlyPrice, 0)}/mo</div>
      </div>
    </Link>
  )
}
