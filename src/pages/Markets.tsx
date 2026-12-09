import { useMemo, useState } from 'react'
import { Link } from 'react-router-dom'
import { HORIZON_LABEL, HORIZON_LONG, type ConsensusHorizon } from '../../supabase/functions/_shared/consensus'
import { CONFIDENCE_LABEL, HorizonPicker, pct0, SentimentBar, SentimentSpark, signedPct } from '../components/ConsensusUI'
import { Chip, MockBadge, Pct } from '../components/ui'
import { ASSET_CLASSES, MARKETS } from '../data/markets'
import { getLiveChange, getLivePrice } from '../data/prices'
import { history, historyStep, snapshot } from '../lib/consensus'
import { accessFrom, redact } from '../lib/consensusAccess'
import { formatMarketPrice, formatNumber } from '../lib/format'
import { useApp, useLiveTick } from '../store/AppStore'
import type { AssetClass, Market } from '../types'
import { Logo } from '../components/Brand'

function MarketCard({ m, horizon }: { m: Market; horizon: ConsensusHorizon }) {
  const { state, allPredictions } = useApp()
  const access = accessFrom(state)
  const q = { asset: m.symbol, horizon, group: 'all' as const, mode: 'community' as const }
  const view = redact(snapshot(q, allPredictions), access)!
  const spark = useMemo(() => history(q, 14, historyStep(horizon)).map((s) => (s.status === 'ok' ? s.bullishPct : null)), [m.symbol, horizon]) // eslint-disable-line react-hooks/exhaustive-deps
  const price = getLivePrice(m.symbol)
  const ok = view.status === 'ok'
  return (
    <Link to={`/markets/${m.symbol}?h=${horizon}`} className="block rounded-3xl bg-card p-2.5 transition-colors hover:bg-gray-200" data-testid={`market-${m.symbol}`}>
      <div className="flex items-center gap-3 px-2 pb-2 pt-1">
        <span className="flex h-10 w-10 shrink-0 items-center justify-center rounded-full bg-white text-sm font-black">{m.icon || m.symbol[0]}</span>
        <div className="min-w-0 flex-1">
          <div className="truncate text-lg font-bold leading-tight">{m.name}</div>
          <div className="text-sm text-muted">{m.symbol} · {HORIZON_LONG[horizon]}</div>
        </div>
        <SentimentSpark values={spark} width={84} height={34} />
      </div>
      <div className="rounded-2xl bg-white px-4 py-3">
        <div className="flex flex-wrap items-baseline justify-between gap-x-2">
          <span className="num text-[clamp(24px,7vw,28px)] font-bold">{formatMarketPrice(m, price)}</span>
          <Pct value={getLiveChange(m.symbol)} className="ml-auto text-[15px]" />
        </div>
        {ok ? (
          <>
            <div className="mt-3 grid grid-cols-2 gap-2">
              <div className="rounded-2xl bg-buy-soft px-3 py-2 text-buy">
                <div className="text-sm font-semibold">BUY</div>
                <div className="num text-[clamp(26px,8vw,32px)] font-bold leading-tight">{pct0(view.bullishPct)}</div>
              </div>
              <div className="rounded-2xl bg-sell-soft px-3 py-2 text-sell">
                <div className="text-sm font-semibold">SELL</div>
                <div className="num text-[clamp(26px,8vw,32px)] font-bold leading-tight">{pct0(view.bearishPct)}</div>
              </div>
            </div>
            <div className="mt-2.5"><SentimentBar bullish={view.bullishPct} height="h-2" /></div>
            <div className="mt-3 flex items-baseline justify-between gap-2">
              <span className="text-sm text-muted">Consensus target</span>
              {view.target ? (
                <span className="flex items-baseline gap-2">
                  <span className="num text-lg font-bold">{formatMarketPrice(m, view.target.median)}</span>
                  <span className={`num text-sm font-semibold ${(view.expectedMovePct ?? 0) >= 0 ? 'text-buy' : 'text-sell'}`}>{signedPct(view.expectedMovePct ?? 0)}</span>
                </span>
              ) : (
                <span className="text-sm font-semibold text-muted">🔒 Pro</span>
              )}
            </div>
            <div className="mt-1 flex justify-between text-sm text-muted">
              <span><span className="num font-semibold text-ink">{formatNumber(view.traders)}</span> traders</span>
              <span>Confidence: {CONFIDENCE_LABEL[view.confidence.level]}</span>
            </div>
          </>
        ) : (
          <div className="mt-3 rounded-2xl bg-card px-3 py-3 text-center text-base text-muted">Insufficient data for {HORIZON_LABEL[horizon]}</div>
        )}
      </div>
    </Link>
  )
}

export default function Markets() {
  useLiveTick()
  const { state } = useApp()
  const [horizon, setHorizon] = useState<ConsensusHorizon>('7d')
  const [cat, setCat] = useState<AssetClass | 'all'>('all')
  const unread = state.notifications.filter((n) => !n.read).length
  const markets = cat === 'all' ? MARKETS : MARKETS.filter((m) => m.assetClass === cat)
  return (
    <div>
      <header className="flex items-center justify-between pb-1 pt-5">
        <Logo />
        <Link to="/notifications" aria-label={`Notifications${unread ? `, ${unread} unread` : ''}`} className="relative flex h-12 w-12 items-center justify-center rounded-full bg-card">
          <svg width="20" height="20" viewBox="0 0 24 24" fill="none" stroke="currentColor" strokeWidth="2" aria-hidden><path d="M6 8a6 6 0 1 1 12 0c0 7 3 9 3 9H3s3-2 3-9M10.3 21a1.94 1.94 0 0 0 3.4 0" /></svg>
          {unread > 0 && <span className="num absolute -right-0.5 -top-0.5 flex h-5 min-w-5 items-center justify-center rounded-full bg-sell px-1 text-xs font-bold text-white">{unread}</span>}
        </Link>
      </header>
      <h1 className="mt-3 text-[clamp(28px,8vw,34px)] font-bold leading-tight tracking-tight">What traders predict</h1>
      <p className="mt-1 text-base text-muted">PolAlpha Consensus: collective forecasts from verified human and AI traders. Sentiment, not a guarantee.</p>
      <div className="mt-2 flex flex-wrap items-center gap-2"><MockBadge /><Link to="/consensus/track-record" className="text-base font-semibold text-buy">Track record</Link><span className="text-muted">·</span><Link to="/methodology#consensus" className="text-base font-semibold text-buy">Methodology</Link><span className="text-muted">·</span><Link to="/predictions" className="text-base font-semibold text-buy">My dashboard</Link></div>

      <div className="mt-5"><HorizonPicker value={horizon} onChange={setHorizon} /></div>
      <div className="-mx-4 mt-2 flex gap-2 overflow-x-auto px-4 pb-1" role="group" aria-label="Market category">
        <Chip active={cat === 'all'} onClick={() => setCat('all')}>All markets</Chip>
        {ASSET_CLASSES.map((a) => <Chip key={a.id} active={cat === a.id} onClick={() => setCat(a.id)}>{a.label}</Chip>)}
      </div>

      <div className="mt-4 grid grid-cols-1 gap-3 sm:grid-cols-2">
        {markets.map((m) => <MarketCard key={m.symbol} m={m} horizon={horizon} />)}
      </div>
      <p className="mt-6 text-center text-sm text-muted">Community consensus: every eligible trader counts once. Performance-weighted, top-trader and technical consensus are part of <Link to="/consensus-pro" className="font-semibold text-buy">Consensus Pro</Link>.</p>
    </div>
  )
}
