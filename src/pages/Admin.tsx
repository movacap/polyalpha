import { useMemo, useState } from 'react'
import { Link } from 'react-router-dom'
import { Bars } from '../components/Charts'
import { Avatar, Button, Card, Chip, DirectionPill, MockBadge, PageHeader, StatusBadge, Stat, cx } from '../components/ui'
import { FLAG_LABELS, REVENUE_HISTORY, SEED_SUBSCRIBERS, type AdminUser } from '../data/admin'
import { getMarket } from '../data/markets'
import { CURRENT_USER, TRADERS, getTrader } from '../data/traders'
import { evaluate } from '../lib/evaluations'
import { formatCompact, formatDateTime, formatMarketPrice, formatNumber, formatPrice, timeAgo } from '../lib/format'
import { earnings, formatUsd } from '../lib/monetization'
import { useApp, useLeaderboard } from '../store/AppStore'

const TABS = ['Overview', 'Users', 'Subscriptions', 'Predictions', 'Scores', 'Revenue', 'Reports', 'Manipulation'] as const
type Tab = (typeof TABS)[number]

function Table({ head, children }: { head: string[]; children: React.ReactNode }) {
  return (
    <div className="overflow-x-auto rounded-3xl bg-card p-2">
      <table className="w-full min-w-[640px] overflow-hidden rounded-2xl bg-white text-left text-base">
        <thead className="border-b-2 border-card text-sm uppercase tracking-wide text-muted">
          <tr>{head.map((h) => <th key={h} className="px-4 py-3 font-semibold">{h}</th>)}</tr>
        </thead>
        <tbody className="divide-y-2 divide-card">{children}</tbody>
      </table>
    </div>
  )
}
const Td = ({ children, className }: { children: React.ReactNode; className?: string }) => <td className={cx('px-4 py-4', className)}>{children}</td>

export default function Admin() {
  const [tab, setTab] = useState<Tab>('Overview')
  const { state, dispatch, allPredictions, showToast } = useApp()
  const board = useLeaderboard()
  const [q, setQ] = useState('')

  const users: AdminUser[] = useMemo(
    () => [
      ...[...TRADERS, CURRENT_USER].map((t) => ({ id: t.id, handle: t.handle, role: (t.kind === 'ai' ? 'ai_agent' : 'trader') as AdminUser['role'], country: t.country, joinedAt: t.joinedAt, status: 'active' as const })),
      ...SEED_SUBSCRIBERS,
    ].map((u) => ({ ...u, status: state.suspended.includes(u.id) ? 'suspended' : 'active' })),
    [state.suspended],
  )

  const last = REVENUE_HISTORY[REVENUE_HISTORY.length - 1]
  const pricing = state.pricing
  const premiumTraders = TRADERS.filter((t) => t.premiumEnabled && t.monthlyPrice != null)
  const totalSubs = premiumTraders.reduce((a, t) => a + t.subscribers, 0)
  const totalFollowers = TRADERS.reduce((a, t) => a + t.followers, 0)
  const mrr = premiumTraders.reduce((a, t) => a + t.subscribers * (t.monthlyPrice ?? 0), 0)
  const now = Date.now()
  const last24h = allPredictions.filter((p) => now - Date.parse(p.publishedAt) < 86400000).length
  const openReports = state.reports.filter((r) => r.status === 'open').length
  const openFlags = state.flags.filter((f) => f.status === 'open').length

  return (
    <div>
      <PageHeader title="Admin" subtitle="Moderation, revenue and platform health" back="/profile" right={<MockBadge />} />
      <div className="-mx-4 mb-6 flex gap-2 overflow-x-auto px-4 pb-1" role="tablist">
        {TABS.map((t) => (
          <Chip key={t} active={tab === t} onClick={() => setTab(t)}>
            {t}
            {t === 'Reports' && openReports > 0 && <span className="ml-1.5 rounded-full bg-sell px-1.5 text-xs text-white">{openReports}</span>}
            {t === 'Manipulation' && openFlags > 0 && <span className="ml-1.5 rounded-full bg-amber-500 px-1.5 text-xs text-white">{openFlags}</span>}
          </Chip>
        ))}
      </div>

      {tab === 'Overview' && (
        <div className="space-y-4">
          <div className="grid grid-cols-1 gap-4 min-[420px]:grid-cols-2 md:grid-cols-4">
            <Stat label="Users" value={formatNumber(users.length + 18240)} sub="+4,2 % this week" />
            <Stat label="Active subscriptions" value={formatNumber(totalSubs)} />
            <Stat label="Gross MRR" value={formatUsd(mrr)} />
            <Stat label={`PolAlpha revenue (${pricing.platformFeePct} %)`} value={formatUsd(mrr * pricing.platformFeePct / 100)} />
            <Stat label="Free follows" value={formatNumber(totalFollowers)} sub={`${formatNumber(premiumTraders.length)} of ${formatNumber(TRADERS.length)} traders offer premium`} />
            <Stat label="Predictions (24 h)" value={formatNumber(last24h)} />
            <Stat label="Total predictions" value={formatNumber(allPredictions.length)} />
            <Stat label="Open reports" value={formatNumber(openReports)} />
            <Stat label="Manipulation alerts" value={formatNumber(openFlags)} />
          </div>
          <Card className="p-3"><div className="rounded-2xl bg-white p-5">
            <div className="mb-3 text-lg font-semibold">Gross subscription revenue · 12 months</div>
            <Bars data={REVENUE_HISTORY.map((r) => ({ label: r.month, value: r.gross }))} format={(v) => formatPrice(v, 0)} height={180} />
          </div></Card>
        </div>
      )}

      {tab === 'Users' && (
        <>
          <input aria-label="Search users" placeholder="Search by handle" value={q} onChange={(e) => setQ(e.target.value)} className="mb-4 h-14 w-full rounded-2xl border-2 border-card bg-card px-5 text-lg outline-none focus:border-ink focus:bg-white" />
          <Table head={['User', 'Role', 'Country', 'Joined', 'Status', '']}>
            {users.filter((u) => u.handle.includes(q.toLowerCase())).map((u) => (
              <tr key={u.id}>
                <Td><span className="font-semibold">@{u.handle}</span></Td>
                <Td><span className="rounded-full bg-gray-100 px-2 py-0.5 text-xs font-semibold">{u.role}</span></Td>
                <Td>{u.country}</Td>
                <Td>{u.joinedAt}</Td>
                <Td><span className={u.status === 'active' ? 'text-buy font-semibold' : 'text-sell font-semibold'}>{u.status}</span></Td>
                <Td className="text-right">
                  <Button size="sm" variant={u.status === 'active' ? 'danger' : 'secondary'} onClick={() => { dispatch({ type: 'suspend', userId: u.id, suspended: u.status === 'active' }); showToast(u.status === 'active' ? `@${u.handle} suspended` : `@${u.handle} reinstated`) }}>
                    {u.status === 'active' ? 'Suspend' : 'Reinstate'}
                  </Button>
                </Td>
              </tr>
            ))}
          </Table>
        </>
      )}

      {tab === 'Subscriptions' && (
        <div className="space-y-4">
          <PricingSettings />
          <Table head={['Trader', 'Offer', 'Followers', 'Subscribers', 'Gross / month', `Trader ${100 - pricing.platformFeePct} %`, `PolAlpha ${pricing.platformFeePct} %`]}>
            {[...TRADERS].sort((a, b) => b.subscribers * (b.monthlyPrice ?? 0) - a.subscribers * (a.monthlyPrice ?? 0)).map((t) => {
              const e = earnings(t.premiumEnabled ? t.subscribers : 0, t.premiumEnabled ? t.monthlyPrice : null, pricing)
              return (
                <tr key={t.id}>
                  <Td><Link to={`/t/${t.handle}`} className="font-semibold">{t.displayName}</Link></Td>
                  <Td className="num">{t.premiumEnabled && t.monthlyPrice != null ? `${formatUsd(t.monthlyPrice)}/mo` : 'Free'}</Td>
                  <Td className="num">{formatNumber(t.followers)}</Td>
                  <Td className="num">{t.premiumEnabled ? formatNumber(t.subscribers) : '—'}</Td>
                  <Td className="num font-semibold">{formatUsd(e.gross)}</Td>
                  <Td className="num">{formatUsd(e.net)}</Td>
                  <Td className="num">{formatUsd(e.commission)}</Td>
                </tr>
              )
            })}
          </Table>
        </div>
      )}

      {tab === 'Predictions' && (
        <Table head={['Published', 'Author', 'Market', 'Direction', 'Target', 'Status']}>
          {allPredictions.slice().sort((a, b) => Date.parse(b.publishedAt) - Date.parse(a.publishedAt)).slice(0, 60).map((p) => {
            const m = getMarket(p.marketSymbol)
            return (
              <tr key={p.id}>
                <Td className="whitespace-nowrap text-muted">{formatDateTime(p.publishedAt)}</Td>
                <Td>{getTrader(p.authorId)?.displayName}</Td>
                <Td><Link to={`/p/${p.id}`} className="font-semibold">{m.name}</Link></Td>
                <Td><DirectionPill direction={p.direction} /></Td>
                <Td className="num">{formatMarketPrice(m, p.targetPrice)}</Td>
                <Td><StatusBadge status={evaluate(p).status} /></Td>
              </tr>
            )
          })}
        </Table>
      )}

      {tab === 'Scores' && (
        <Table head={['Rank', 'Trader', 'Score', 'Accuracy', 'Consistency', 'Difficulty', 'Scored', 'Trivial excl.', 'Duplicates']}>
          {board.map((r) => {
            const t = getTrader(r.traderId)!
            const b = r.stats.breakdown
            return (
              <tr key={r.traderId}>
                <Td className="num">{r.rank}</Td>
                <Td><span className="flex items-center gap-2"><Avatar name={t.displayName} color={t.avatarColor} size={26} />{t.displayName}</span></Td>
                <Td className="num font-bold">{formatNumber(b.score, 1)}{b.provisional && <span className="ml-1 text-xs font-normal text-amber-700">prov.</span>}</Td>
                <Td className="num">{formatNumber(b.accuracy * 100, 1)} %</Td>
                <Td className="num">{formatNumber(b.consistency * 100, 0)} %</Td>
                <Td className="num">{formatNumber(b.difficulty * 100, 0)} %</Td>
                <Td className="num">{b.scored}</Td>
                <Td className={cx('num', b.trivialExcluded > 10 && 'font-bold text-sell')}>{b.trivialExcluded}</Td>
                <Td className="num">{b.duplicatesDiscounted}</Td>
              </tr>
            )
          })}
        </Table>
      )}

      {tab === 'Revenue' && (
        <div className="space-y-4">
          <div className="grid grid-cols-1 gap-4 min-[420px]:grid-cols-2 md:grid-cols-4">
            <Stat label="Gross (this month)" value={formatPrice(last.gross, 0)} />
            <Stat label={`Paid to traders (${100 - state.pricing.platformFeePct} %)`} value={formatPrice(last.gross * (1 - state.pricing.platformFeePct / 100), 0)} />
            <Stat label={`PolAlpha (${state.pricing.platformFeePct} %)`} value={formatPrice(last.gross * state.pricing.platformFeePct / 100, 0)} />
            <Stat label="Subscriptions" value={formatCompact(last.subscriptions)} />
          </div>
          <Table head={['Month', 'Subscriptions', 'Gross', 'Traders 80 %', 'PolAlpha 20 %']}>
            {[...REVENUE_HISTORY].reverse().map((r) => (
              <tr key={r.month}>
                <Td>{r.month}</Td>
                <Td className="num">{formatNumber(r.subscriptions)}</Td>
                <Td className="num font-semibold">{formatPrice(r.gross, 0)}</Td>
                <Td className="num">{formatPrice(r.gross * (1 - state.pricing.platformFeePct / 100), 0)}</Td>
                <Td className="num">{formatPrice(r.gross * state.pricing.platformFeePct / 100, 0)}</Td>
              </tr>
            ))}
          </Table>
        </div>
      )}

      {tab === 'Reports' && (
        <div className="space-y-3">
          {state.reports.map((r) => (
            <Card key={r.id} className="flex flex-wrap items-center gap-4 p-5">
              <div className="min-w-0 flex-1">
                <div className="text-lg font-semibold">{r.reason}</div>
                <div className="text-base text-muted">
                  {r.targetType} · <Link className="underline" to={r.targetType === 'trader' ? `/t/${getTrader(r.targetId)?.handle}` : `/p/${r.targetId}`}>{r.targetType === 'trader' ? getTrader(r.targetId)?.displayName : r.targetId}</Link> · by {r.reporter} · {timeAgo(r.createdAt)}
                </div>
              </div>
              {r.status === 'open' ? (
                <div className="flex gap-2">
                  <Button size="sm" onClick={() => dispatch({ type: 'report_status', id: r.id, status: 'resolved' })}>Take action</Button>
                  <Button size="sm" variant="secondary" onClick={() => dispatch({ type: 'report_status', id: r.id, status: 'dismissed' })}>Dismiss</Button>
                </div>
              ) : (
                <span className="text-sm font-semibold text-muted">{r.status}</span>
              )}
            </Card>
          ))}
        </div>
      )}

      {tab === 'Manipulation' && (
        <div className="space-y-3">
          {state.flags.map((f) => {
            const t = getTrader(f.traderId)
            return (
              <Card key={f.id} className="p-5">
                <div className="flex flex-wrap items-center gap-2">
                  <span className={cx('rounded-full px-2 py-0.5 text-xs font-bold uppercase', f.severity === 'high' ? 'bg-sell-soft text-sell' : f.severity === 'medium' ? 'bg-amber-50 text-amber-700' : 'bg-gray-100 text-gray-600')}>{f.severity}</span>
                  <span className="font-semibold">{FLAG_LABELS[f.kind]}</span>
                  <span className="text-sm text-muted">· {t?.displayName} · {timeAgo(f.detectedAt)}</span>
                </div>
                <p className="mt-3 rounded-2xl bg-white p-4 text-base">{f.detail}</p>
                {f.status === 'open' ? (
                  <div className="mt-3 flex gap-2">
                    <Button size="sm" variant="danger" onClick={() => dispatch({ type: 'flag_status', id: f.id, status: 'confirmed' })}>Confirm & penalize</Button>
                    <Button size="sm" variant="secondary" onClick={() => dispatch({ type: 'flag_status', id: f.id, status: 'cleared' })}>Clear</Button>
                  </div>
                ) : (
                  <div className="mt-2 text-sm font-semibold text-muted">{f.status}</div>
                )}
              </Card>
            )
          })}
        </div>
      )}
    </div>
  )
}

function PricingSettings() {
  const { state, dispatch, showToast } = useApp()
  const p = state.pricing
  const [min, setMin] = useState(String(p.minPriceUsd))
  const [rec, setRec] = useState(String(p.recommendedPriceUsd))
  const [fee, setFee] = useState(String(p.platformFeePct))
  const nMin = Number(min)
  const nRec = Number(rec)
  const nFee = Number(fee)
  const error = !(nMin >= 1 && nMin <= 999) ? 'Minimum price must be between $1 and $999' : !(nRec >= nMin && nRec <= 999) ? 'Recommended price must be at least the minimum' : !(nFee >= 0 && nFee <= 50) ? 'Commission must be between 0 % and 50 %' : null
  const field = (label: string, value: string, set: (v: string) => void, suffix: string) => (
    <label className="block min-w-0">
      <span className="mb-1 block text-sm font-medium text-muted">{label}</span>
      <span className="flex items-center gap-2 rounded-2xl bg-white px-4">
        <input aria-label={label} inputMode="decimal" value={value} onChange={(e) => set(e.target.value.replace(',', '.'))} className="num h-12 min-w-0 flex-1 bg-transparent text-lg font-bold outline-none" />
        <span className="text-muted">{suffix}</span>
      </span>
    </label>
  )
  return (
    <Card className="p-4" >
      <div className="px-1 pb-3 text-lg font-semibold">Premium subscription settings</div>
      <div className="grid grid-cols-1 gap-3 sm:grid-cols-3">
        {field('Minimum price (USD / month)', min, setMin, '$')}
        {field('Recommended price (USD / month)', rec, setRec, '$')}
        {field('PolAlpha commission', fee, setFee, '%')}
      </div>
      {error && <p className="mt-2 px-1 text-sm font-semibold text-sell">{error}</p>}
      <div className="mt-3 flex items-center justify-between gap-3 px-1">
        <p className="text-sm text-muted">Following stays free. Changes apply to new prices; existing subscriptions keep their price until the trader changes it.</p>
        <Button size="sm" disabled={!!error} onClick={() => { dispatch({ type: 'pricing', patch: { minPriceUsd: nMin, recommendedPriceUsd: nRec, platformFeePct: nFee } }); showToast('Premium settings saved') }}>Save</Button>
      </div>
    </Card>
  )
}
