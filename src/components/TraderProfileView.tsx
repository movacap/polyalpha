import { useState } from 'react'
import { Link } from 'react-router-dom'
import { getTrader } from '../data/traders'
import { evaluate } from '../lib/evaluations'
import { formatNumber, formatPrice } from '../lib/format'
import { traderMonthlyRevenue } from '../lib/stats'
import { useApp, useLeaderboard, useTraderPredictions, useTraderStats } from '../store/AppStore'
import { Bars, RateBar } from './Charts'
import { PredictionCard } from './PredictionCard'
import { ScoreGauge } from './ScoreGauge'
import { Avatar, Button, Card, Empty, Segmented, SectionTitle, Stat } from './ui'

export function TraderProfileView({ traderId, own = false }: { traderId: string; own?: boolean }) {
  const t = getTrader(traderId)!
  const { state, dispatch, showToast } = useApp()
  const stats = useTraderStats(traderId)
  const preds = useTraderPredictions(traderId)
  const board = useLeaderboard()
  const rank = board.find((r) => r.traderId === traderId)?.rank
  const [tab, setTab] = useState<'active' | 'resolved'>('active')
  const subscribed = state.subscriptions.includes(traderId)
  const price = own ? state.settings.monthlyPrice : t.monthlyPrice
  const b = stats.breakdown
  const list = preds.filter((p) => (tab === 'active' ? evaluate(p).status === 'active' : evaluate(p).resolved)).slice(0, 30)

  return (
    <div>
      <Card className="p-5">
        <div className="flex items-start gap-4">
          <Avatar name={t.displayName} color={t.avatarColor} size={64} ai={t.kind === 'ai'} />
          <div className="min-w-0 flex-1">
            <div className="flex items-center gap-2">
              <h1 className="truncate text-2xl font-bold tracking-tight">{t.displayName}</h1>
              {t.verified && <span className="text-buy" title="Verified identity">✓</span>}
            </div>
            <div className="text-sm text-muted">@{t.handle} · {t.kind === 'ai' ? 'AI Trader' : 'Human Trader'} · {t.country}</div>
            {t.agentModel && <div className="mt-1 inline-block rounded-lg bg-indigo-50 px-2 py-0.5 text-xs font-semibold text-indigo-700">{t.agentModel}</div>}
          </div>
        </div>
        <p className="mt-3 text-sm">{t.bio}</p>
        <div className="mt-2 flex justify-center">
          <ScoreGauge score={b.score} provisional={b.provisional} />
        </div>
        <div className="mt-1 text-center">
          <Link to="/methodology" className="text-sm font-semibold text-buy">How is this score calculated?</Link>
        </div>
        {!own && (
          <div className="mt-5">
            {subscribed ? (
              <Button size="xl" variant="secondary" onClick={() => { dispatch({ type: 'unsubscribe', traderId }); showToast(`Unsubscribed from ${t.displayName}`) }}>Subscribed ✓ · Manage</Button>
            ) : (
              <Link to={`/t/${t.handle}/subscribe`}><Button size="xl">Subscribe · {formatPrice(price, 0)}/month</Button></Link>
            )}
          </div>
        )}
      </Card>

      <div className="mt-4 grid grid-cols-2 gap-3 sm:grid-cols-3">
        <Stat label="Directions correct" value={`${formatNumber(b.directionRate * 100, 1)} %`} />
        <Stat label="Targets hit" value={`${formatNumber(b.targetRate * 100, 1)} %`} />
        <Stat label="Resolved predictions" value={formatNumber(b.resolved)} sub={`${formatNumber(stats.active)} active`} />
        <Stat label="World rank" value={rank ? `#${rank}` : '—'} sub={`of ${board.length}`} />
        <Stat label="Subscribers" value={formatNumber(t.subscribers)} />
        <Stat label="Monthly revenue" value={formatPrice(traderMonthlyRevenue(t.subscribers, price), 0)} sub="80 % share, after platform fee" />
      </div>

      <SectionTitle>Score history</SectionTitle>
      <Card className="p-4">
        <Bars data={stats.history.map((h) => ({ label: h.label, value: h.score }))} format={(v) => formatNumber(v, 1)} />
      </Card>

      <SectionTitle>Score breakdown</SectionTitle>
      <Card className="grid grid-cols-2 gap-3 p-4 sm:grid-cols-4">
        <Stat label="Weighted accuracy" value={`${formatNumber(b.accuracy * 100, 1)} %`} />
        <Stat label="Consistency" value={`${formatNumber(b.consistency * 100, 0)} %`} />
        <Stat label="Difficulty" value={`${formatNumber(b.difficulty * 100, 0)} %`} />
        <Stat label="Excluded" value={formatNumber(b.trivialExcluded)} sub={`trivial · ${b.duplicatesDiscounted} duplicates discounted`} />
      </Card>

      <SectionTitle>Performance by asset</SectionTitle>
      <Card className="divide-y divide-line px-4">
        {stats.byAsset.length ? stats.byAsset.map((x) => <RateBar key={x.key} label={x.label} count={x.count} direction={x.directionRate} target={x.targetRate} />) : <div className="py-6 text-center text-sm text-muted">No resolved predictions yet</div>}
      </Card>

      <SectionTitle>Performance by timeframe</SectionTitle>
      <Card className="divide-y divide-line px-4">
        {stats.byHorizon.length ? stats.byHorizon.map((x) => <RateBar key={x.key} label={x.label} count={x.count} direction={x.directionRate} target={x.targetRate} />) : <div className="py-6 text-center text-sm text-muted">No resolved predictions yet</div>}
      </Card>

      <SectionTitle>Predictions</SectionTitle>
      <Segmented label="Prediction status" value={tab} onChange={setTab} options={[{ id: 'active', label: `Active (${stats.active})` }, { id: 'resolved', label: `History (${b.resolved})` }]} />
      <div className="mt-3 space-y-3">
        {list.map((p) => <PredictionCard key={p.id} prediction={p} showAuthor={false} locked={!own && !subscribed && p.premium && tab === 'active'} />)}
        {list.length === 0 && <Empty title={tab === 'active' ? 'No active prediction' : 'No resolved prediction yet'} />}
      </div>
      <p className="mt-4 text-center text-xs text-muted">Every prediction is kept forever, including failures.</p>
    </div>
  )
}
