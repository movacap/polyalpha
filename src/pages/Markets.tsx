import { useMemo, useState } from 'react'
import { Link, useNavigate } from 'react-router-dom'
import { HORIZON_LABEL, HORIZON_LONG, type ConsensusHorizon } from '../../supabase/functions/_shared/consensus'
import { CONFIDENCE_LABEL, pct0, SentimentBar, SentimentSpark, signedPct } from '../components/ConsensusUI'
import { MockBadge, Pct } from '../components/ui'
import { TraderPredictionCard } from '../components/TraderPredictionCard'
import { topTraderPredictions } from '../lib/discovery'
import { ASSET_CLASSES, MARKETS } from '../data/markets'
import { getLiveChange, getLivePrice } from '../data/prices'
import { CONSENSUS_HORIZONS, history, historyStep, snapshot } from '../lib/consensus'
import { accessFrom, redact } from '../lib/consensusAccess'
import { formatMarketPrice, formatNumber } from '../lib/format'
import { useApp, useLeaderboard, useLiveTick } from '../store/AppStore'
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
  // Expected move is always shown relative to the price displayed on this card.
  const move = view.target ? view.target.median / price - 1 : null
  return (
    <Link to={`/markets/${m.symbol}?h=${horizon}`} className="block rounded-[28px] bg-card p-2 transition-colors hover:bg-gray-200" data-testid={`market-${m.symbol}`}>
      <div className="flex items-center gap-3 px-3 pb-3 pt-3">
        <span className="flex h-11 w-11 shrink-0 items-center justify-center rounded-full bg-white text-sm font-black">{m.icon || m.symbol[0]}</span>
        <div className="min-w-0 flex-1">
          <div className="truncate text-lg font-bold leading-tight">{m.name}</div>
          <div className="text-sm text-muted">{m.symbol}</div>
        </div>
        <SentimentSpark values={spark} width={76} height={32} />
      </div>
      <div className="rounded-[22px] bg-white p-5">
        <div className="flex flex-wrap items-baseline justify-between gap-x-2">
          <span className="num text-[clamp(26px,7.4vw,30px)] font-bold leading-tight">{formatMarketPrice(m, price)}</span>
          <Pct value={getLiveChange(m.symbol)} className="ml-auto text-[15px]" />
        </div>
        {ok ? (
          <>
            <div className="mt-5 grid grid-cols-2 gap-4">
              <div className="text-buy">
                <div className="text-sm font-semibold tracking-wide">BUY</div>
                <div className="num text-[clamp(32px,9.5vw,40px)] font-bold leading-none">{pct0(view.bullishPct)}</div>
              </div>
              <div className="text-right text-sell">
                <div className="text-sm font-semibold tracking-wide">SELL</div>
                <div className="num text-[clamp(32px,9.5vw,40px)] font-bold leading-none">{pct0(view.bearishPct)}</div>
              </div>
            </div>
            <div className="mt-4"><SentimentBar bullish={view.bullishPct} height="h-2" /></div>
            <div className="mt-5">
              <div className="text-sm text-muted">Consensus target · {HORIZON_LONG[horizon]}</div>
              {view.target ? (
                <div className="mt-1 flex flex-wrap items-baseline justify-between gap-x-2">
                  <span className="num text-[clamp(22px,6.4vw,26px)] font-bold leading-tight">{formatMarketPrice(m, view.target.median)}</span>
                  <span className={`num ml-auto text-[15px] font-semibold ${(move ?? 0) >= 0 ? 'text-buy' : 'text-sell'}`}>{signedPct(move ?? 0)}</span>
                </div>
              ) : (
                <div className="mt-1 text-base font-semibold text-muted">🔒 Consensus Pro</div>
              )}
            </div>
            <div className="mt-4 flex justify-between text-[13px] text-muted">
              <span><span className="num">{formatNumber(view.traders)}</span> traders</span>
              <span>Confidence {CONFIDENCE_LABEL[view.confidence.level].toLowerCase()}</span>
            </div>
          </>
        ) : (
          <div className="mt-5 text-base text-muted">Insufficient data for {HORIZON_LABEL[horizon]}</div>
        )}
      </div>
    </Link>
  )
}

function Select({ label, value, onChange, children }: { label: string; value: string; onChange: (v: string) => void; children: React.ReactNode }) {
  return (
    <label className="block min-w-0">
      <span className="mb-1.5 block text-sm font-medium text-muted">{label}</span>
      <span className="relative block">
        <select aria-label={label} value={value} onChange={(e) => onChange(e.target.value)} className="h-12 w-full appearance-none truncate rounded-2xl bg-card pl-4 pr-10 text-base font-semibold outline-none focus:ring-2 focus:ring-ink">
          {children}
        </select>
        <svg className="pointer-events-none absolute right-3.5 top-1/2 -translate-y-1/2 text-muted" width="16" height="16" viewBox="0 0 24 24" fill="none" stroke="currentColor" strokeWidth="2.5" aria-hidden><path d="m6 9 6 6 6-6" /></svg>
      </span>
    </label>
  )
}

function TopTraderPredictions() {
  const { allPredictions } = useApp()
  const board = useLeaderboard()
  const rows = useMemo(() => new Map(board.map((r) => [r.traderId, r])), [board])
  const top = useMemo(() => topTraderPredictions(allPredictions, board, 3), [allPredictions, board])
  return (
    <section className="mt-10" aria-labelledby="top-predictions-title" data-testid="top-trader-predictions">
      <div className="flex items-baseline justify-between gap-3">
        <h2 id="top-predictions-title" className="text-[clamp(24px,6.8vw,30px)] font-bold leading-tight tracking-tight">Top Trader Predictions</h2>
        <Link to="/predictions" className="flex min-h-11 shrink-0 items-center text-[15px] font-semibold text-buy">View all</Link>
      </div>
      <p className="mt-2 text-base text-muted">Latest predictions from top-ranked traders.</p>
      <div className="mt-6 space-y-6">
        {top.map((p) => <TraderPredictionCard key={p.id} prediction={p} row={rows.get(p.authorId)} />)}
        {top.length === 0 && <p className="text-base text-muted">No active prediction from ranked traders right now.</p>}
      </div>
    </section>
  )
}

export default function Markets() {
  useLiveTick()
  const { state } = useApp()
  const navigate = useNavigate()
  const [horizon, setHorizon] = useState<ConsensusHorizon>('7d')
  const [cat, setCat] = useState<AssetClass | 'all'>('all')
  const unread = state.notifications.filter((n) => !n.read).length
  const markets = cat === 'all' ? MARKETS : MARKETS.filter((m) => m.assetClass === cat)
  return (
    <div className="px-2">
      <header className="flex items-center justify-between pt-5">
        <Logo />
        <Link to="/notifications" aria-label={`Notifications${unread ? `, ${unread} unread` : ''}`} className="relative flex h-11 w-11 items-center justify-center rounded-full bg-card">
          <svg width="20" height="20" viewBox="0 0 24 24" fill="none" stroke="currentColor" strokeWidth="2" aria-hidden><path d="M6 8a6 6 0 1 1 12 0c0 7 3 9 3 9H3s3-2 3-9M10.3 21a1.94 1.94 0 0 0 3.4 0" /></svg>
          {unread > 0 && <span className="num absolute -right-0.5 -top-0.5 flex h-5 min-w-5 items-center justify-center rounded-full bg-sell px-1 text-xs font-bold text-white">{unread}</span>}
        </Link>
      </header>

      <section className="pt-10" data-testid="home-hero">
        <h1 className="text-[clamp(28px,8.2vw,52px)] font-extrabold leading-[1.05] tracking-tight">Predict. Prove. <span className="text-buy">Earn.</span></h1>
        <p className="mt-4 text-lg leading-relaxed text-muted">Build a verified track record.<br />Turn your market expertise into income.</p>
        <button type="button" onClick={() => navigate('/create')} className="mt-6 flex h-[62px] w-full items-center justify-center rounded-2xl bg-ink text-lg font-semibold text-white transition-colors hover:bg-gray-800">+ New prediction</button>
      </section>

      <TopTraderPredictions />

      <section className="mt-10" aria-labelledby="consensus-title">
        <MockBadge className="mb-3 px-2 py-0.5 text-[11px]" />
        <h2 id="consensus-title" className="whitespace-nowrap text-[clamp(24px,6.8vw,30px)] font-bold leading-tight tracking-tight">Market Consensus</h2>
        <p className="mt-3 text-base text-muted">The collective intelligence of traders.</p>
        <div className="mt-6 grid grid-cols-2 gap-3">
          <Select label="Timeframe" value={horizon} onChange={(v) => setHorizon(v as ConsensusHorizon)}>
            {CONSENSUS_HORIZONS.map((h) => <option key={h} value={h}>{HORIZON_LONG[h]}</option>)}
          </Select>
          <Select label="Market" value={cat} onChange={(v) => setCat(v as AssetClass | 'all')}>
            <option value="all">All markets</option>
            {ASSET_CLASSES.map((a) => <option key={a.id} value={a.id}>{a.label}</option>)}
          </Select>
        </div>

        <div className="mt-6 grid grid-cols-1 gap-6 sm:grid-cols-2">
          {markets.map((m) => <MarketCard key={m.symbol} m={m} horizon={horizon} />)}
        </div>
      </section>

      <nav aria-label="Consensus information" className="mt-10 flex items-center justify-center gap-2 text-[15px]">
        <Link to="/consensus/track-record" className="flex min-h-11 items-center px-2 font-semibold text-buy">Track record</Link>
        <span className="text-muted">·</span>
        <Link to="/methodology#consensus" className="flex min-h-11 items-center px-2 font-semibold text-buy">Methodology</Link>
        <span className="text-muted">·</span>
        <Link to="/methodology#about" className="flex min-h-11 items-center px-2 font-semibold text-buy">About</Link>
      </nav>
      <p className="mt-3 text-center text-[13px] leading-relaxed text-muted">Consensus is collective sentiment, not a guaranteed forecast or investment advice. Performance-weighted, top-trader and technical consensus are part of <Link to="/consensus-pro" className="font-semibold text-buy">Consensus Pro</Link>.</p>
    </div>
  )
}
