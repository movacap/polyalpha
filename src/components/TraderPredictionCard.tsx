import { Link } from 'react-router-dom'
import { getMarket } from '../data/markets'
import { CURRENT_USER_ID, getTrader } from '../data/traders'
import { evaluate } from '../lib/evaluations'
import { formatMarketPrice, formatNumber, timeAgo } from '../lib/format'
import { timeframeDisplay } from '../lib/timeframes'
import { useApp, useLiveTick, type LeaderboardRow } from '../store/AppStore'
import type { Prediction } from '../types'
import { Avatar, DirectionPill, StatusBadge, cx } from './ui'

/**
 * A prediction is locked for the viewer while it is an active premium prediction
 * of a trader they do not subscribe to. Locked cards never receive the direction,
 * target or levels: only what a public preview may show.
 */
export function isLockedFor(p: Prediction, subscriptions: string[]) {
  return p.premium && p.authorId !== CURRENT_USER_ID && !subscriptions.includes(p.authorId) && evaluate(p).status === 'active'
}

/** Marketplace prediction card: trader identity and verified record, then the prediction itself. */
export function TraderPredictionCard({ prediction: p, row }: { prediction: Prediction; row?: LeaderboardRow }) {
  useLiveTick()
  const { state } = useApp()
  const m = getMarket(p.marketSymbol)
  const t = getTrader(p.authorId)
  const e = evaluate(p)
  const locked = isLockedFor(p, state.subscriptions)
  const tf = timeframeDisplay(p.timeframe, p.publishedAt, p.expiresAt)
  const b = row?.stats.breakdown
  const move = p.targetPrice / p.referencePrice - 1
  if (!t) return null
  return (
    <article className="rounded-[28px] bg-card p-2" data-testid="trader-prediction" data-id={p.id} data-locked={locked ? 'true' : 'false'}>
      <div className="flex items-center gap-3 px-3 pb-3 pt-3">
        <Link to={`/t/${t.handle}`} aria-label={`${t.displayName} profile`} className="shrink-0">
          <Avatar name={t.displayName} color={t.avatarColor} size={44} ai={t.kind === 'ai'} />
        </Link>
        <div className="min-w-0 flex-1">
          <div className="flex min-w-0 items-center gap-1.5">
            <Link to={`/t/${t.handle}`} className="truncate text-base font-bold hover:underline">@{t.handle}</Link>
            {t.verified && <span className="shrink-0 text-buy" title="Verified identity" aria-label="Verified">✓</span>}
            <span className="shrink-0 rounded-full bg-white px-2 py-0.5 text-xs font-semibold text-muted">{t.kind === 'ai' ? 'AI' : 'Human'}</span>
          </div>
          <div className="truncate text-sm text-muted">
            {b ? (b.provisional ? `Score ${formatNumber(b.score, 1)} · provisional` : `Score ${formatNumber(b.score, 1)} · #${row!.rank} world`) : 'Unranked'}
          </div>
        </div>
        {e.status === 'active' ? <span className="shrink-0 self-start pt-1 text-sm text-muted">{timeAgo(p.publishedAt)}</span> : <StatusBadge status={e.status} />}
      </div>

      <div className="rounded-[22px] bg-white p-5">
        <div className="flex items-start justify-between gap-3">
          <div className="min-w-0">
            <div className="truncate text-xl font-bold leading-tight">{m.name}</div>
            <div className="text-sm text-muted">{m.symbol} · {tf.long}{e.status !== 'active' ? ` · published ${timeAgo(p.publishedAt)}` : ''}</div>
          </div>
          {locked ? <span className="shrink-0 rounded-full bg-card px-3 py-1 text-sm font-bold text-muted">🔒 Premium</span> : <DirectionPill direction={p.direction} className="shrink-0" />}
        </div>

        <div className="mt-5 grid grid-cols-2 gap-4">
          <div className="min-w-0">
            <div className="text-sm text-muted">Reference price</div>
            <div className="num truncate text-[clamp(20px,5.6vw,24px)] font-bold leading-tight">{formatMarketPrice(m, p.referencePrice)}</div>
          </div>
          <div className="min-w-0 text-right">
            <div className="text-sm text-muted">Price target</div>
            {locked ? (
              <div className="text-[clamp(20px,5.6vw,24px)] font-bold leading-tight text-muted">🔒</div>
            ) : (
              <div className={cx('num truncate text-[clamp(20px,5.6vw,24px)] font-bold leading-tight', move >= 0 ? 'text-buy' : 'text-sell')}>{formatMarketPrice(m, p.targetPrice)}</div>
            )}
          </div>
        </div>
        {!locked && (
          <div className="mt-2 flex justify-between text-sm text-muted">
            <span>Expected move</span>
            <span className={cx('num font-semibold', move >= 0 ? 'text-buy' : 'text-sell')}>{move >= 0 ? '+' : '−'}{formatNumber(Math.abs(move) * 100, 2)} %</span>
          </div>
        )}

        {locked ? (
          <Link to={`/t/${t.handle}/subscribe`} className="mt-5 flex h-12 w-full items-center justify-center rounded-2xl bg-ink text-base font-semibold text-white">Subscribe to @{t.handle}</Link>
        ) : (
          <Link to={`/p/${p.id}`} className="mt-5 flex h-12 w-full items-center justify-center rounded-2xl bg-card text-base font-semibold hover:bg-gray-200">View prediction</Link>
        )}
      </div>
    </article>
  )
}
