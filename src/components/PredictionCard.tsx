import { Link } from 'react-router-dom'
import { getMarket } from '../data/markets'
import { getTrader } from '../data/traders'
import { evaluate } from '../lib/evaluations'
import { formatDuration, formatMarketPrice, formatPct, timeAgo } from '../lib/format'
import { timeframeLabel } from '../lib/timeframes'
import { useLiveTick } from '../store/AppStore'
import type { Prediction } from '../types'
import { Avatar, Card, DirectionPill, ProgressBar, StatusBadge, cx } from './ui'

export function PredictionCard({ prediction: p, locked = false, showAuthor = true }: { prediction: Prediction; locked?: boolean; showAuthor?: boolean }) {
  useLiveTick()
  const m = getMarket(p.marketSymbol)
  const t = getTrader(p.authorId)
  const e = evaluate(p)
  const targetPct = (p.targetPrice - p.referencePrice) / p.referencePrice
  return (
    <Card className="p-4 pa-pop">
      <Link to={`/p/${p.id}`} className="block" aria-label={`${p.direction} ${m.name} prediction`}>
        {showAuthor && t && (
          <div className="mb-3 flex items-center gap-2.5">
            <Avatar name={t.displayName} color={t.avatarColor} size={32} ai={t.kind === 'ai'} />
            <div className="min-w-0 flex-1">
              <div className="truncate text-sm font-semibold">{t.displayName}</div>
              <div className="text-xs text-muted">{timeAgo(p.publishedAt)} · 🔒 locked</div>
            </div>
            <StatusBadge status={e.status} />
          </div>
        )}
        <div className="flex items-center justify-between gap-2">
          <div className="flex items-center gap-2">
            <span className="text-lg font-bold">{m.name}</span>
            <DirectionPill direction={p.direction} />
            {p.mode === 'pro' && <span className="rounded-full bg-gray-100 px-2 py-0.5 text-[11px] font-bold text-gray-600">PRO</span>}
          </div>
          <span className="rounded-lg bg-gray-100 px-2 py-0.5 text-xs font-bold text-gray-600">{timeframeLabel(p.timeframe)}</span>
        </div>
        <div className={cx('mt-3 grid grid-cols-2 gap-3', locked && 'select-none blur-[6px]')} aria-hidden={locked}>
          <div>
            <div className="text-xs text-muted">Target</div>
            <div className="num text-xl font-bold">
              {formatMarketPrice(m, p.targetPrice)} <span className={cx('text-sm', targetPct >= 0 ? 'text-buy' : 'text-sell')}>{formatPct(targetPct)}</span>
            </div>
          </div>
          <div className="text-right">
            <div className="text-xs text-muted">{e.status === 'active' ? 'Current' : 'Final'}</div>
            <div className="num text-xl font-bold">{formatMarketPrice(m, e.currentPrice)}</div>
          </div>
        </div>
        {locked ? (
          <div className="mt-3 rounded-xl bg-canvas px-3 py-2 text-center text-sm font-semibold">🔒 Subscribe to see target and levels in real time</div>
        ) : (
          <div className="mt-3 space-y-1.5">
            <ProgressBar value={e.progress} tone={p.direction === 'BUY' ? 'buy' : 'sell'} />
            <div className="flex justify-between text-xs text-muted">
              <span className="num">{Math.round(Math.max(0, e.progress) * 100)} % to target</span>
              <span>{e.status === 'active' ? `${formatDuration(e.timeRemainingMs)} left` : e.targetHit ? 'Target hit ✓' : e.directionCorrect ? 'Direction correct' : 'Missed'}</span>
            </div>
          </div>
        )}
      </Link>
    </Card>
  )
}
