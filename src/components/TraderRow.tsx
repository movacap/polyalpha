import { Link } from 'react-router-dom'
import { formatCompact, formatNumber } from '../lib/format'
import { formatUsd, isPremium } from '../lib/monetization'
import type { TraderStats } from '../lib/stats'
import { metricProvisional, metricValue, offerOf, RANK_METRICS, useApp, type RankMetric } from '../store/AppStore'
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
  const { state } = useApp()
  const offer = offerOf(trader, state)
  return (
    <Link to={`/t/${trader.handle}`} className="flex items-center gap-2.5 rounded-3xl bg-card p-3 transition-colors hover:bg-gray-200" data-testid="trader-row">
      <span className={cx('num w-6 text-center text-lg font-bold', rank <= 3 ? 'text-ink' : 'text-muted')}>{rank}</span>
      <Avatar name={trader.displayName} color={trader.avatarColor} ai={trader.kind === 'ai'} />
      <div className="min-w-0 flex-1">
        <div className="text-lg font-semibold leading-tight">
          {trader.displayName}
          {trader.verified && <span title="Verified" className="ml-1.5 text-buy">✓</span>}
        </div>
        {/* Metrics wrap onto a new line instead of being cut off. */}
        <div className="mt-0.5 flex flex-wrap gap-x-1.5 text-sm leading-snug text-muted">
          {metric === 'score' ? (
            <>
              <span className="whitespace-nowrap"><span className="num">{Math.round(b.directionRate * 100)} %</span> direction ·</span>
              <span className="whitespace-nowrap"><span className="num">{formatNumber(b.resolved)}</span> resolved ·</span>
              <span className="whitespace-nowrap"><span className="num">{formatCompact(offer.followers)}</span> followers</span>
            </>
          ) : (
            <>
              <span className="whitespace-nowrap">PolAlpha <span className="num">{formatNumber(b.score, 1)}</span> ·</span>
              <span className="whitespace-nowrap"><span className="num">{b.resolved}</span> resolved ·</span>
              <span className="whitespace-nowrap"><span className="num">{t.eligibleTests}</span> level tests</span>
            </>
          )}
        </div>
      </div>
      <div className="w-[104px] shrink-0 text-right">
        <div className="rounded-2xl bg-white px-3 py-2" title={label}>
          <div className={cx('num whitespace-nowrap text-[24px] font-bold leading-none', v == null && 'text-gray-400')} data-testid="row-metric">{formatMetric(metric, v)}</div>
          <div className="mt-1 truncate text-xs font-semibold text-muted">{metricProvisional(stats, metric) && v != null ? 'Provisional' : label.replace(' accuracy', '').replace(' Score', '')}</div>
        </div>
        <div className="mt-1 pr-1 text-[11px] leading-tight text-muted" data-testid="row-offer">
          {isPremium(offer) ? <>Premium from<br /><span className="num">{formatUsd(offer.monthlyPrice!)}</span>/mo</> : 'Free'}
        </div>
      </div>
    </Link>
  )
}
