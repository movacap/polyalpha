import { Link } from 'react-router-dom'
import { Button, MockBadge, PageHeader } from '../components/ui'
import { formatDate, formatNumber } from '../lib/format'
import { useApp } from '../store/AppStore'

const FREE = ['Bullish and bearish sentiment', 'BUY and SELL percentages', 'Number of participating traders', 'Community consensus target', 'Consensus track record']
const PRO = [
  'Performance-weighted consensus',
  'Top 100, Top 10 %, Top 1 % and Verified traders',
  'Human vs AI consensus',
  'Target range, bull and bear targets',
  'Consensus support and resistance levels',
  'Target distributions',
  'Consensus evolution and comparisons',
  'Top contributing traders',
  'Sentiment, target and level alerts',
]

export default function ConsensusPro() {
  const { state, dispatch, showToast } = useApp()
  const { active, since } = state.consensusPro
  const price = state.consensusConfig.monthlyPriceUsd
  return (
    <div className="pt-4">
      <PageHeader back={true} title="Consensus Pro" subtitle={<span className="flex items-center gap-2">PolAlpha Consensus, in depth <MockBadge /></span>} />

      <section className="rounded-3xl bg-card p-2.5">
        <div className="rounded-2xl bg-white px-5 py-5">
          <div className="text-base font-medium text-muted">Monthly subscription</div>
          <div className="num text-[clamp(38px,12vw,48px)] font-bold leading-tight">${formatNumber(price)}<span className="text-xl font-semibold text-muted"> / month</span></div>
          <div className="text-sm text-muted">Cancel anytime. Market information only: no trading, no investment advice.</div>
        </div>
      </section>

      <section className="mt-4 rounded-3xl bg-card p-2.5">
        <div className="rounded-2xl bg-white px-5 py-4">
          <div className="text-lg font-bold">Included in Pro</div>
          <ul className="mt-2 space-y-2">{PRO.map((f) => <li key={f} className="flex gap-3 text-base"><span className="font-bold text-buy">✓</span>{f}</li>)}</ul>
        </div>
        <div className="mt-2 rounded-2xl bg-white px-5 py-4">
          <div className="text-lg font-bold">Always free</div>
          <ul className="mt-2 space-y-2">{FREE.map((f) => <li key={f} className="flex gap-3 text-base text-muted"><span>•</span>{f}</li>)}</ul>
        </div>
      </section>

      <div className="mt-6">
        {active ? (
          <>
            <div className="mb-3 rounded-3xl bg-buy-soft px-5 py-4 text-base font-semibold text-buy" data-testid="pro-active">Consensus Pro is active{since ? ` since ${formatDate(since)}` : ''}.</div>
            <Button size="xl" variant="secondary" onClick={() => { dispatch({ type: 'consensus_pro', active: false }); showToast('Consensus Pro cancelled') }}>Cancel subscription</Button>
          </>
        ) : (
          <Button size="xl" onClick={() => { dispatch({ type: 'consensus_pro', active: true }); showToast('Consensus Pro activated (simulated payment)') }}>Subscribe · ${formatNumber(price)}/month</Button>
        )}
        <p className="mt-3 text-center text-sm text-muted">Phase 1 demo: no card is charged. Live billing goes through Stripe once connected.</p>
      </div>
      <p className="mt-6 text-center text-sm text-muted">Consensus reflects what traders predict. It is not a guaranteed forecast. <Link to="/consensus/track-record" className="font-semibold text-buy">See the track record</Link></p>
    </div>
  )
}
