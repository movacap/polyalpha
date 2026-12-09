import { useMemo } from 'react'
import { useSearchParams } from 'react-router-dom'
import { AccuracyHistory } from '../components/TechnicalPerformance'
import { formatMetric } from '../components/TraderRow'
import { Avatar, MockBadge, PageHeader, cx } from '../components/ui'
import { TRADERS, getTrader } from '../data/traders'
import { metricProvisional, metricValue, RANK_METRICS, useTraderStats } from '../store/AppStore'
import { SelectField } from './Traders'

const pick = (handle: string | null, fallback: number) => TRADERS.find((t) => t.handle === handle) ?? TRADERS[fallback]

export default function Compare() {
  const [params, setParams] = useSearchParams()
  const a = pick(params.get('a'), 0)
  const b = pick(params.get('b'), a.id === TRADERS[1].id ? 0 : 1)
  const set = (k: 'a' | 'b', handle: string) => {
    const next = new URLSearchParams(params)
    next.set('a', k === 'a' ? handle : a.handle)
    next.set('b', k === 'b' ? handle : b.handle)
    setParams(next, { replace: true })
  }
  const sa = useTraderStats(a.id)
  const sb = useTraderStats(b.id)
  const rows = useMemo(() => RANK_METRICS.map((m) => ({ m, va: metricValue(sa, m.id), vb: metricValue(sb, m.id), pa: metricProvisional(sa, m.id), pb: metricProvisional(sb, m.id) })), [sa, sb])

  return (
    <div>
      <PageHeader title="Compare" subtitle="Two traders, same methodology" back right={<MockBadge />} />
      <div className="grid grid-cols-2 gap-3">
        {([['a', a], ['b', b]] as const).map(([k, t]) => (
          <SelectField key={k} label={k === 'a' ? 'Trader A' : 'Trader B'} value={t.handle} onChange={(v) => set(k, v)}>
            {TRADERS.map((x) => <option key={x.id} value={x.handle}>{x.displayName}</option>)}
          </SelectField>
        ))}
      </div>
      <div className="mt-4 grid grid-cols-2 gap-3">
        {[a, b].map((t) => (
          <div key={t.id} className="flex min-w-0 items-center gap-2.5 rounded-3xl bg-card p-3">
            <Avatar name={t.displayName} color={t.avatarColor} ai={t.kind === 'ai'} size={40} />
            <div className="min-w-0">
              <div className="truncate text-base font-semibold">{getTrader(t.id)!.displayName}</div>
              <div className="truncate text-sm text-muted">{t.kind === 'ai' ? 'AI Trader' : 'Human Trader'}</div>
            </div>
          </div>
        ))}
      </div>

      <div className="mt-4 space-y-3" data-testid="compare-table">
        {rows.map(({ m, va, vb, pa, pb }) => {
          const win = va != null && vb != null && va !== vb ? (va > vb ? 'a' : 'b') : null
          return (
            <div key={m.id} className="rounded-3xl bg-card p-2.5" data-testid={`cmp-${m.id}`}>
              <div className="px-2 pb-1.5 pt-1 text-sm font-medium text-muted">{m.label}</div>
              <div className="grid grid-cols-2 gap-2">
                {([['a', va, pa], ['b', vb, pb]] as const).map(([k, v, prov]) => (
                  <div key={k} className={cx('rounded-2xl bg-white px-3.5 py-3', win === k && 'ring-2 ring-buy')}>
                    <div className={cx('num whitespace-nowrap text-[clamp(24px,7vw,30px)] font-bold leading-tight', v == null ? 'text-gray-400' : win === k ? 'text-buy' : 'text-ink')}>{formatMetric(m.id, v)}</div>
                    <div className="mt-0.5 text-sm text-muted">{v == null ? 'Not enough data' : prov ? 'Provisional' : win === k ? 'Leads' : ' '}</div>
                  </div>
                ))}
              </div>
            </div>
          )
        })}
      </div>

      <h2 className="mb-4 mt-10 text-xl font-bold">Technical accuracy over time</h2>
      <div className="space-y-3">
        {[{ t: a, s: sa }, { t: b, s: sb }].map(({ t, s }) => (
          <div key={t.id} className="rounded-3xl bg-card p-2.5">
            <div className="px-2 pb-1.5 pt-1 text-base font-semibold">{t.displayName}</div>
            <div className="rounded-2xl bg-white p-4"><AccuracyHistory data={s.technicalHistory} /></div>
          </div>
        ))}
      </div>
    </div>
  )
}
