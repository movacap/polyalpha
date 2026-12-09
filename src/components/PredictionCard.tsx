import { Link } from 'react-router-dom'
import { getMarket } from '../data/markets'
import { getTrader } from '../data/traders'
import { evaluate } from '../lib/evaluations'
import { formatDuration, formatMarketPrice, timeAgo } from '../lib/format'
import { timeframeLabel } from '../lib/timeframes'
import { useLiveTick } from '../store/AppStore'
import type { Prediction } from '../types'
import { Avatar, Card, DirectionPill, Pct, ProgressBar, StatusBadge, cx } from './ui'

export function PredictionCard({ prediction: p, locked = false, showAuthor = true }: { prediction: Prediction; locked?: boolean; showAuthor?: boolean }) {
  useLiveTick()
  const m = getMarket(p.marketSymbol)
  const t = getTrader(p.authorId)
  const e = evaluate(p)
  const targetPct = (p.targetPrice - p.referencePrice) / p.referencePrice
  return (
    <Card className="p-3 pa-pop">
      <Link to={`/p/${p.id}`} className="block" aria-label={locked ? `Premium ${m.name} prediction` : `${p.direction} ${m.name} prediction`}>
        {showAuthor && t && (
          <div className="flex items-center gap-3 px-2 pb-3 pt-1">
            <Avatar name={t.displayName} color={t.avatarColor} size={40} ai={t.kind === 'ai'} />
            <div className="min-w-0 flex-1">
              <div className="truncate text-base font-semibold">{t.displayName}</div>
              <div className="text-sm text-muted">{timeAgo(p.publishedAt)} · 🔒 locked</div>
            </div>
            <StatusBadge status={e.status} />
          </div>
        )}
        <div className="rounded-2xl bg-white px-5 py-4">
          <div className="flex items-center justify-between gap-2">
            <div className="flex items-center gap-2">
              <span className="text-xl font-bold">{m.name}</span>
              {locked ? <span className="rounded-full bg-card px-3 py-1 text-sm font-bold text-muted">Premium</span> : <DirectionPill direction={p.direction} />}
              {p.mode === 'pro' && <span className="rounded-full bg-card px-2.5 py-1 text-sm font-bold text-gray-600">PRO</span>}
            </div>
            <span className="flex items-center gap-1.5">
              {p.premium && <span title="Premium prediction" aria-label="Premium prediction" className="text-sm">🔒</span>}
              <span className="rounded-lg bg-card px-2.5 py-1 text-sm font-bold text-gray-600">{timeframeLabel(p.timeframe)}</span>
            </span>
          </div>
          {locked ? (
            // Locked: the direction and target are not rendered at all (not merely blurred).
            <div className="mt-4">
              <div className="text-sm text-muted">Price target</div>
              <div className="mt-1 price-secondary text-gray-300" aria-label="Hidden for non-subscribers">🔒 ••••••</div>
            </div>
          ) : (
            <div className="mt-4">
              <div className="text-sm text-muted">Price target</div>
              <div className="mt-1 flex items-baseline justify-between gap-3">
                <span className={cx('price-secondary', targetPct >= 0 ? 'text-buy' : 'text-sell')}>{formatMarketPrice(m, p.targetPrice)}</span>
                <Pct value={targetPct} className="text-base" />
              </div>
            </div>
          )}
          <div className="mt-3 flex items-baseline justify-between gap-3">
            <span className="text-sm text-muted">{e.status === 'active' ? 'Current price' : 'Final price'}</span>
            <span className="num text-xl font-bold">{formatMarketPrice(m, e.currentPrice)}</span>
          </div>
        </div>
        {locked ? (
          <div className="mt-3 rounded-2xl bg-white px-4 py-4 text-center text-base font-semibold">🔒 Subscribe to see target and levels in real time</div>
        ) : (
          <div className="space-y-2 px-2 pb-1 pt-4">
            <ProgressBar value={e.progress} tone={p.direction === 'BUY' ? 'buy' : 'sell'} />
            <div className="flex justify-between text-sm text-muted">
              <span className="num">{Math.round(Math.max(0, e.progress) * 100)} % to target</span>
              <span>{e.status === 'active' ? `${formatDuration(e.timeRemainingMs)} left` : e.targetHit ? 'Target hit ✓' : e.directionCorrect ? 'Direction correct' : 'Missed'}</span>
            </div>
          </div>
        )}
      </Link>
    </Card>
  )
}
