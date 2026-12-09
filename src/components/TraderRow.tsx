import { Link } from 'react-router-dom'
import { formatNumber, formatPrice } from '../lib/format'
import type { TraderStats } from '../lib/stats'
import { metricProvisional, metricValue, RANK_METRICS, type RankMetric } from '../store/AppStore'
import type { Trader } from '../types'
import { Avatar, cx } from './ui'

export function formatMetric(m: RankMetric, v: number | null) {
  if (v == null) return '—'
  return m === 'score' || m === 'technical' ? formatNumber(v, 1) : `${formatNumber(v * 100, 0)} %`
}

export function TraderRow({ trader, stats, rank, metric = 'score' }: { trader: Trader; stats: TraderStats; rank: number; metric?: RankMetric }) {
  const b = stats.breakdown
  const t = stats.technical
  const v = metricValue(stats, metric)
  const label = RANK_METRICS.find((x) => x.id === metric)!.label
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
          {metric === 'score' ? (
            <>Tech <span className="num">{t.eligibleTests ? formatNumber(t.score, 1) : '—'}</span> · <span className="num">{Math.round(b.directionRate * 100)} %</span> direction · <span className="num">{formatPrice(trader.monthlyPrice, 0)}</span>/mo</>
          ) : (
            <>PolyAlpha <span className="num">{formatNumber(b.score, 1)}</span> · <span className="num">{b.resolved}</span> resolved · <span className="num">{t.eligibleTests}</span> level tests</>
          )}
        </div>
      </div>
      <div className="w-[92px] shrink-0 rounded-2xl bg-white px-3 py-2 text-right" title={label}>
        <div className={cx('num whitespace-nowrap text-[24px] font-bold leading-none', v == null && 'text-gray-400')} data-testid="row-metric">{formatMetric(metric, v)}</div>
        <div className="mt-1 truncate text-xs font-semibold text-muted">{metricProvisional(stats, metric) && v != null ? 'Provisional' : label.replace(' accuracy', '').replace(' Score', '')}</div>
      </div>
    </Link>
  )
}
