import { Link } from 'react-router-dom'
import { TraderProfileView } from '../components/TraderProfileView'
import { Card, MockBadge, PageHeader, SectionTitle, Toggle } from '../components/ui'
import { CURRENT_USER_ID } from '../data/traders'
import { SUPPORTED_LOCALES } from '../lib/format'
import { formatUsd } from '../lib/monetization'
import { useApp } from '../store/AppStore'

export default function Profile() {
  const { state, dispatch } = useApp()
  const s = state.settings
  const set = (patch: Partial<typeof s>) => dispatch({ type: 'settings', patch })
  return (
    <div>
      <PageHeader title="Profile" right={<MockBadge />} />
      <TraderProfileView traderId={CURRENT_USER_ID} own />

      <Link to="/dashboard" className="mt-5 flex items-center justify-between rounded-3xl bg-card px-5 py-4 text-lg font-semibold hover:bg-gray-200" data-testid="dashboard-link">
        <span>My dashboard<span className="block text-sm font-normal text-muted">Your score, top traders and latest public predictions</span></span>
        <span aria-hidden className="text-2xl text-muted">›</span>
      </Link>

      <Link to="/monetization" className="mt-3 flex items-center justify-between rounded-3xl bg-card px-5 py-4 text-lg font-semibold hover:bg-gray-200" data-testid="monetization-link">
        <span>Monetization<span className="block text-sm font-normal text-muted">{s.premiumEnabled && s.monthlyPrice != null ? `Premium · ${formatUsd(s.monthlyPrice)}/month` : 'Free · premium subscriptions off'}</span></span>
        <span aria-hidden className="text-2xl text-muted">›</span>
      </Link>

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
