import { useState } from 'react'
import { Link } from 'react-router-dom'
import { getTrader } from '../data/traders'
import { evaluate } from '../lib/evaluations'
import { formatDate, formatNumber } from '../lib/format'
import { formatUsd, isPremium } from '../lib/monetization'
import { offerOf, useApp, useLeaderboard, useTraderPredictions, useTraderStats } from '../store/AppStore'
import { Bars, RateBar } from './Charts'
import { PredictionCard } from './PredictionCard'
import { ScoreGauge } from './ScoreGauge'
import { AccuracyHistory, SupportResistanceCards, TechnicalPerformance } from './TechnicalPerformance'
import { Avatar, Card, Empty, Segmented, SectionTitle, Stat } from './ui'

export function TraderProfileView({ traderId, own = false }: { traderId: string; own?: boolean }) {
  const t = getTrader(traderId)!
  const { state, dispatch, showToast } = useApp()
  const stats = useTraderStats(traderId)
  const preds = useTraderPredictions(traderId)
  const board = useLeaderboard()
  const rank = board.find((r) => r.traderId === traderId)?.rank
  const [tab, setTab] = useState<'active' | 'resolved'>('active')
  const subscribed = state.subscriptions.includes(traderId)
  const following = state.follows.includes(traderId)
  const offer = offerOf(t, state)
  const premium = isPremium(offer)
  const info = state.subscriptionInfo[traderId]
  const [manage, setManage] = useState(false)
  const b = stats.breakdown
  const list = preds.filter((p) => (tab === 'active' ? evaluate(p).status === 'active' : evaluate(p).resolved)).slice(0, 30)

  return (
    <div>
      <Card className="p-6">
        <div className="flex items-start gap-4">
          <Avatar name={t.displayName} color={t.avatarColor} size={64} ai={t.kind === 'ai'} />
          <div className="min-w-0 flex-1">
            <div className="flex items-center gap-2">
              <h1 className="truncate text-2xl font-bold tracking-tight">{t.displayName}</h1>
              {t.verified && <span className="text-buy" title="Verified identity">✓</span>}
            </div>
            <div className="text-base text-muted">@{t.handle} · {t.kind === 'ai' ? 'AI Trader' : 'Human Trader'} · {t.country}</div>
            {t.agentModel && <div className="mt-1 inline-block rounded-lg bg-indigo-50 px-2 py-0.5 text-xs font-semibold text-indigo-700">{t.agentModel}</div>}
          </div>
        </div>
        <p className="mt-4 text-base">{t.bio}</p>
        <div className="mt-4 flex justify-center rounded-3xl bg-white py-4">
          <ScoreGauge score={b.score} provisional={b.provisional} />
        </div>
        <div className="mt-1 text-center">
          <Link to="/methodology" className="text-base font-semibold text-buy">How is this score calculated?</Link>
        </div>
        {!own && (
          <div className="mt-5 space-y-3" data-testid="profile-actions">
            {following ? (
              <button type="button" onClick={() => { dispatch({ type: 'unfollow', traderId }); showToast(`You unfollowed ${t.displayName}`) }} className="flex h-[62px] w-full items-center justify-center rounded-2xl bg-white text-lg font-semibold">Following ✓</button>
            ) : (
              <button type="button" onClick={() => { dispatch({ type: 'follow', traderId }); showToast(`You follow ${t.displayName} for free`) }} className="flex h-[62px] w-full items-center justify-center rounded-2xl bg-ink text-lg font-semibold text-white">Follow — Free</button>
            )}
            {premium && (subscribed ? (
              <button type="button" aria-expanded={manage} onClick={() => setManage(!manage)} className="flex h-[62px] w-full items-center justify-center rounded-2xl bg-buy-soft text-lg font-semibold text-buy">Subscribed ✓ · Manage</button>
            ) : (
              <Link to={`/t/${t.handle}/subscribe`} className="flex h-[62px] w-full items-center justify-center rounded-2xl bg-buy text-lg font-semibold text-white">Subscribe — {formatUsd(offer.monthlyPrice!)}/month</Link>
            ))}
            {premium && subscribed && manage && info && (
              <div className="rounded-2xl bg-white p-4 text-base" data-testid="manage-subscription">
                <div className="flex justify-between"><span className="text-muted">Price</span><span className="num font-semibold">{formatUsd(info.priceUsd)}/month</span></div>
                <div className="mt-1 flex justify-between"><span className="text-muted">{info.cancelAtPeriodEnd ? 'Access ends' : 'Renews'}</span><span className="font-semibold">{formatDate(info.renewsAt)}</span></div>
                {info.cancelAtPeriodEnd ? (
                  <button type="button" onClick={() => { dispatch({ type: 'resume_subscription', traderId }); showToast('Subscription resumed') }} className="mt-3 flex h-12 w-full items-center justify-center rounded-2xl bg-card font-semibold">Resume subscription</button>
                ) : (
                  <button type="button" onClick={() => { dispatch({ type: 'cancel_subscription', traderId }); showToast(`Cancelled · premium access until ${formatDate(info.renewsAt)}`) }} className="mt-3 flex h-12 w-full items-center justify-center rounded-2xl bg-card font-semibold text-sell">Cancel subscription</button>
                )}
                <p className="mt-2 text-sm text-muted">Cancelling keeps premium access until the end of the paid period. You keep following {t.displayName} for free.</p>
              </div>
            )}
            <div className="flex flex-wrap justify-center gap-x-4 text-[15px]">
              <a href="#performance" className="flex min-h-11 items-center font-semibold text-buy">View verified performance</a>
              {premium && <a href="#predictions" className="flex min-h-11 items-center font-semibold text-buy">Discover premium predictions</a>}
            </div>
          </div>
        )}
      </Card>

      <div id="performance" className="mt-5 grid scroll-mt-20 grid-cols-2 gap-3">
        <PerfCard label="Directions correct" value={`${formatNumber(b.directionRate * 100, 1)} %`} />
        <PerfCard label="Targets hit" value={`${formatNumber(b.targetRate * 100, 1)} %`} />
        <SupportResistanceCards t={stats.technical} />
      </div>

      <div className="mt-4 grid grid-cols-1 gap-4 min-[420px]:grid-cols-2 sm:grid-cols-3">
        <Stat label="Resolved predictions" value={formatNumber(b.resolved)} sub={`${formatNumber(stats.active)} active`} />
        <Stat label="World rank" value={rank ? `#${rank}` : '—'} sub={`of ${board.length}`} />
        <Stat label="Followers" value={formatNumber(offer.followers)} sub="Free" />
        <Stat label="Premium subscribers" value={premium ? formatNumber(offer.subscribers) : '—'} sub={premium ? `${formatUsd(offer.monthlyPrice!)}/month` : 'Free trader'} />
      </div>

      <SectionTitle action={<Link to={`/compare?a=${t.handle}`} className="text-base font-semibold text-buy">Compare</Link>}>Technical performance</SectionTitle>
      <TechnicalPerformance stats={stats} />

      <SectionTitle>Technical accuracy over time</SectionTitle>
      <Card className="p-3"><div className="rounded-2xl bg-white p-4">
        <AccuracyHistory data={stats.technicalHistory} />
      </div></Card>
      <div className="mt-2 text-center">
        <Link to="/methodology#technical" className="text-base font-semibold text-buy">How are levels evaluated?</Link>
      </div>

      <SectionTitle>Score history</SectionTitle>
      <Card className="p-3"><div className="rounded-2xl bg-white p-4">
        <Bars data={stats.history.map((h) => ({ label: h.label, value: h.score }))} format={(v) => formatNumber(v, 1)} />
      </div></Card>

      <SectionTitle>Score breakdown</SectionTitle>
      <div className="grid grid-cols-1 gap-4 min-[420px]:grid-cols-2 sm:grid-cols-4">
        <Stat label="Weighted accuracy" value={`${formatNumber(b.accuracy * 100, 1)} %`} />
        <Stat label="Consistency" value={`${formatNumber(b.consistency * 100, 0)} %`} />
        <Stat label="Difficulty" value={`${formatNumber(b.difficulty * 100, 0)} %`} />
        <Stat label="Excluded" value={formatNumber(b.trivialExcluded)} sub={`trivial · ${b.duplicatesDiscounted} duplicates discounted`} />
      </div>

      <SectionTitle>Performance by asset</SectionTitle>
      <Card className="divide-y-2 divide-white px-5">
        {stats.byAsset.length ? stats.byAsset.map((x) => <RateBar key={x.key} label={x.label} count={x.count} direction={x.directionRate} target={x.targetRate} />) : <div className="py-6 text-center text-sm text-muted">No resolved predictions yet</div>}
      </Card>

      <SectionTitle>Performance by timeframe</SectionTitle>
      <Card className="divide-y-2 divide-white px-5">
        {stats.byHorizon.length ? stats.byHorizon.map((x) => <RateBar key={x.key} label={x.label} count={x.count} direction={x.directionRate} target={x.targetRate} />) : <div className="py-6 text-center text-sm text-muted">No resolved predictions yet</div>}
      </Card>

      <div id="predictions" className="scroll-mt-20"><SectionTitle>Predictions</SectionTitle></div>
      <Segmented label="Prediction status" value={tab} onChange={setTab} options={[{ id: 'active', label: `Active (${stats.active})` }, { id: 'resolved', label: `History (${b.resolved})` }]} />
      <div className="mt-4 space-y-4">
        {list.map((p) => <PredictionCard key={p.id} prediction={p} showAuthor={false} locked={!own && !subscribed && p.premium && tab === 'active'} />)}
        {list.length === 0 && <Empty title={tab === 'active' ? 'No active prediction' : 'No resolved prediction yet'} />}
      </div>
      <p className="mt-5 text-center text-sm text-muted">Every prediction is kept forever, including failures.</p>
    </div>
  )
}

function PerfCard({ label, value }: { label: string; value: string }) {
  return (
    <div className="min-w-0 rounded-3xl bg-card p-2.5">
      <div className="truncate px-2 pb-1.5 pt-1 text-sm font-medium text-muted">{label}</div>
      <div className="rounded-2xl bg-white px-3.5 py-3">
        <div className="num whitespace-nowrap text-[clamp(26px,7.5vw,34px)] font-bold leading-tight">{value}</div>
      </div>
    </div>
  )
}
