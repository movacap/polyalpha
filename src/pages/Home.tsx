import { Link, useNavigate } from 'react-router-dom'
import { MarketRow } from '../components/MarketRow'
import { PredictionCard } from '../components/PredictionCard'
import { ScoreGauge } from '../components/ScoreGauge'
import { TraderRow } from '../components/TraderRow'
import { Button, Card, MockBadge, SectionTitle } from '../components/ui'
import { MARKETS } from '../data/markets'
import { CURRENT_USER_ID, getTrader } from '../data/traders'
import { useApp, useLeaderboard } from '../store/AppStore'

export function Logo() {
  return (
    <Link to="/" className="flex items-center gap-2" aria-label="PolyAlpha home">
      <svg width="30" height="30" viewBox="0 0 64 64" aria-hidden><rect width="64" height="64" rx="16" fill="#059669" /><path d="M16 42 L28 28 L36 35 L48 20" stroke="#fff" strokeWidth="6" fill="none" strokeLinecap="round" strokeLinejoin="round" /></svg>
      <span className="text-xl font-extrabold tracking-tight">PolyAlpha</span>
    </Link>
  )
}

export default function Home() {
  const navigate = useNavigate()
  const { state, allPredictions } = useApp()
  const board = useLeaderboard()
  const me = board.find((r) => r.traderId === CURRENT_USER_ID)
  const unread = state.notifications.filter((n) => !n.read).length
  const recent = allPredictions.filter((p) => p.authorId !== CURRENT_USER_ID && !p.premium).slice(0, 4)
  return (
    <div>
      <header className="flex items-center justify-between pb-2 pt-5">
        <Logo />
        <div className="flex items-center gap-2">
          <Link to="/notifications" aria-label={`Notifications${unread ? `, ${unread} unread` : ''}`} className="relative flex h-12 w-12 items-center justify-center rounded-full bg-card">
            <svg width="20" height="20" viewBox="0 0 24 24" fill="none" stroke="currentColor" strokeWidth="2" aria-hidden><path d="M6 8a6 6 0 1 1 12 0c0 7 3 9 3 9H3s3-2 3-9M10.3 21a1.94 1.94 0 0 0 3.4 0" /></svg>
            {unread > 0 && <span className="num absolute -right-0.5 -top-0.5 flex h-5 min-w-5 items-center justify-center rounded-full bg-sell px-1 text-xs font-bold text-white">{unread}</span>}
          </Link>
        </div>
      </header>
      <MockBadge />

      <Card className="mt-5 p-6">
        <div className="text-sm font-semibold uppercase tracking-wider text-buy">Predict. Prove. Earn.</div>
        <h1 className="mt-2 text-3xl font-bold leading-tight tracking-tight">Publish a prediction. Build a track record nobody can fake.</h1>
        <p className="mt-3 text-lg text-muted">Every call is locked, timestamped and scored against real market data. No trading, no betting, no custody.</p>
        <Button size="xl" className="mt-5" onClick={() => navigate('/create')}>+ New prediction</Button>
      </Card>

      {me && (
        <Link to="/profile" className="mt-4 block">
          <Card className="flex items-center gap-4 p-4"><div className="rounded-2xl bg-white p-2">
            <ScoreGauge score={me.stats.breakdown.score} provisional={me.stats.breakdown.provisional} size={150} label="Your score" /></div>
            <div className="flex-1">
              <div className="text-base text-muted">World rank</div>
              <div className="price-main">#{me.rank}</div>
              <div className="mt-1 text-base text-muted"><span className="num">{me.stats.active}</span> active · <span className="num">{me.stats.breakdown.resolved}</span> resolved</div>
            </div>
          </Card>
        </Link>
      )}

      <SectionTitle>Markets</SectionTitle>
      <Card className="divide-y-2 divide-white px-5">
        {MARKETS.slice(0, 8).map((m) => (
          <Link key={m.symbol} to={`/create?market=${m.symbol}`} className="block" aria-label={`Predict ${m.name}`}>
            <MarketRow market={m} />
          </Link>
        ))}
      </Card>

      <SectionTitle action={<Link to="/traders" className="text-sm font-semibold text-buy">See all</Link>}>Top traders</SectionTitle>
      <div className="space-y-3">
        {board.slice(0, 3).map((r) => {
          const t = getTrader(r.traderId)!
          return <TraderRow key={r.traderId} trader={t} stats={r.stats} rank={r.rank} />
        })}
      </div>

      <SectionTitle>Latest public predictions</SectionTitle>
      <div className="space-y-4">
        {recent.map((p) => <PredictionCard key={p.id} prediction={p} />)}
      </div>
    </div>
  )
}
