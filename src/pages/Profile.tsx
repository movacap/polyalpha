import { Link } from 'react-router-dom'
import { NumberField } from '../components/NumberField'
import { TraderProfileView } from '../components/TraderProfileView'
import { Button, Card, MockBadge, PageHeader, SectionTitle, Toggle } from '../components/ui'
import { CURRENT_USER_ID } from '../data/traders'
import { SUPPORTED_LOCALES } from '../lib/format'
import { useApp } from '../store/AppStore'

export default function Profile() {
  const { state, dispatch, showToast } = useApp()
  const s = state.settings
  const set = (patch: Partial<typeof s>) => dispatch({ type: 'settings', patch })
  return (
    <div>
      <PageHeader title="Profile" right={<MockBadge />} />
      <TraderProfileView traderId={CURRENT_USER_ID} own />

      <Link to="/predictions" className="mt-5 flex items-center justify-between rounded-3xl bg-card px-5 py-4 text-lg font-semibold hover:bg-gray-200" data-testid="dashboard-link">
        <span>My dashboard<span className="block text-sm font-normal text-muted">Your score, top traders and latest public predictions</span></span>
        <span aria-hidden className="text-2xl text-muted">›</span>
      </Link>

      <SectionTitle>Monetization</SectionTitle>
      <Card className="space-y-4 p-4">
        <div>
          <div className="mb-2 text-sm font-semibold text-muted">Your monthly subscription price (USD)</div>
          <NumberField size="lg" label="Monthly price" value={s.monthlyPrice} decimals={2} onCommit={(n) => set({ monthlyPrice: Math.max(1, Math.min(999, Math.round(n * 100) / 100)) })} />
          <p className="mt-2 text-sm text-muted">You keep 80 %. PolAlpha keeps 20 % to run the platform. Between 1 $ and 999 $.</p>
        </div>
        <div className="flex items-center justify-between gap-3 rounded-2xl bg-white p-5">
          <div>
            <div className="font-semibold">Payouts with Stripe Connect</div>
            <div className="text-sm text-muted">{state.stripeConnected ? 'Connected · payouts on the 1st of every month' : 'Connect a payout account to get paid'}</div>
          </div>
          {state.stripeConnected ? <span className="font-semibold text-buy">✓ Ready</span> : (
            <Button size="sm" onClick={() => { dispatch({ type: 'stripe_connect' }); showToast('Stripe Connect onboarding completed (simulated)') }}>Connect</Button>
          )}
        </div>
      </Card>

      <SectionTitle>Notifications</SectionTitle>
      <Card className="divide-y-2 divide-white">
        {([
          ['notifyNew', 'New predictions from traders I follow'],
          ['notifyLevels', 'Targets, supports & resistances reached'],
          ['notifyResults', 'Results at expiry'],
        ] as const).map(([k, label]) => (
          <div key={k} className="flex items-center justify-between px-5 py-5">
            <span className="pr-4 text-base font-medium">{label}</span>
            <Toggle label={label} checked={s[k]} onChange={(v) => set({ [k]: v })} />
          </div>
        ))}
      </Card>

      <SectionTitle>Preferences</SectionTitle>
      <Card className="p-4">
        <label htmlFor="locale" className="text-sm font-semibold text-muted">Number format</label>
        <select id="locale" value={s.locale} onChange={(e) => set({ locale: e.target.value })} className="mt-3 h-14 w-full rounded-2xl bg-white px-4 text-lg">
          {SUPPORTED_LOCALES.map((l) => <option key={l.id} value={l.id}>{l.label}</option>)}
        </select>
      </Card>

      <SectionTitle>More</SectionTitle>
      <Card className="divide-y-2 divide-white">
        {[
          ['/methodology', 'PolAlpha Score methodology'],
          ['/developers', 'AI agent API & keys'],
          ['/notifications', 'Notifications'],
          ['/admin', 'Admin dashboard'],
        ].map(([to, label]) => (
          <Link key={to} to={to} className="flex items-center justify-between px-5 py-5 text-lg font-medium hover:bg-gray-200">{label}<span className="text-muted">›</span></Link>
        ))}
      </Card>
      <p className="mt-10 text-center text-sm text-muted">PolAlpha — Predict. Prove. Earn.<br />PolAlpha is an information platform. It does not offer trading, betting, leverage or custody of funds, and nothing on it is financial advice.</p>
    </div>
  )
}
