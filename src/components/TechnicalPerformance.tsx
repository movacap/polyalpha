import type { LevelStat, TechnicalBreakdown } from '../../supabase/functions/_shared/technicalScore'
import { TECH_METHOD } from '../../supabase/functions/_shared/technicalScore'
import { formatNumber } from '../lib/format'
import type { TraderStats } from '../lib/stats'
import { cx } from './ui'

export const pct = (v: number | null, d = 0) => (v == null ? '—' : `${formatNumber(v * 100, d)} %`)

/** Green = validated share, red = broken share of the tested levels; gray when nothing was tested. */
export function SplitBar({ good, bad }: { good: number; bad: number }) {
  const total = good + bad
  return (
    <div className="flex h-3 w-full overflow-hidden rounded-full bg-white ring-1 ring-gray-200" role="img" aria-label={total ? `${good} validated, ${bad} broken` : 'Not tested yet'}>
      {total > 0 && (
        <>
          <div className="h-full bg-buy" style={{ width: `${(good / total) * 100}%` }} />
          <div className="h-full bg-sell/80" style={{ width: `${(bad / total) * 100}%` }} />
        </>
      )}
    </div>
  )
}

/** Large two-column performance card: label, big percentage, sample size and a clean bar. */
export function AccuracyCard({ label, value, good, bad, sub, testId }: { label: string; value: number | null; good: number; bad: number; sub?: string; testId?: string }) {
  const tone = value == null ? 'text-gray-400' : value >= 0.5 ? 'text-buy' : 'text-sell'
  return (
    <div className="min-w-0 rounded-3xl bg-card p-2.5" data-testid={testId}>
      <div className="truncate px-1.5 pb-1.5 pt-1 text-[13px] font-medium text-muted min-[400px]:text-sm">{label}</div>
      <div className="rounded-2xl bg-white px-3.5 py-3">
        <div className={cx('num whitespace-nowrap text-[clamp(26px,7.5vw,34px)] font-bold leading-tight', tone)}>{pct(value)}</div>
        <div className="mt-1 truncate text-sm text-muted">{sub ?? (good + bad ? `${good} of ${good + bad} tests` : 'Not tested yet')}</div>
        <div className="mt-2.5"><SplitBar good={good} bad={bad} /></div>
      </div>
    </div>
  )
}

export function SupportResistanceCards({ t }: { t: TechnicalBreakdown }) {
  const sup = t.perLevel.filter((l) => l.key.startsWith('s'))
  const res = t.perLevel.filter((l) => l.key.startsWith('r'))
  const sum = (xs: LevelStat[], k: 'validated' | 'broken') => xs.reduce((a, b) => a + b[k], 0)
  return (
    <>
      <AccuracyCard label="Support accuracy" value={t.supportAccuracy} good={sum(sup, 'validated')} bad={sum(sup, 'broken')} testId="support-accuracy" />
      <AccuracyCard label="Resistance accuracy" value={t.resistanceAccuracy} good={sum(res, 'validated')} bad={sum(res, 'broken')} testId="resistance-accuracy" />
    </>
  )
}

function CountCard({ label, value, tone = 'ink', sub }: { label: string; value: string; tone?: 'ink' | 'buy' | 'sell' | 'gray'; sub?: string }) {
  return (
    <div className="flex min-w-0 flex-col rounded-3xl bg-card p-2.5">
      <div className="truncate px-1.5 pb-1.5 pt-1 text-sm font-medium text-muted">{label}</div>
      <div className="flex-1 rounded-2xl bg-white px-3.5 py-3">
        <div className={cx('num text-[clamp(24px,7vw,30px)] font-bold leading-tight', { ink: 'text-ink', buy: 'text-buy', sell: 'text-sell', gray: 'text-gray-500' }[tone])}>{value}</div>
        <div className="mt-0.5 truncate text-sm text-muted">{sub ?? '\u00a0'}</div>
      </div>
    </div>
  )
}

function Component({ label, value }: { label: string; value: number }) {
  return (
    <div>
      <div className="flex items-baseline justify-between">
        <span className="text-base font-medium">{label}</span>
        <span className="num text-lg font-bold">{formatNumber(value * 100, 0)} %</span>
      </div>
      <div className="mt-1.5 h-2.5 overflow-hidden rounded-full bg-card"><div className="h-full rounded-full bg-buy" style={{ width: `${Math.max(0, Math.min(1, value)) * 100}%` }} /></div>
    </div>
  )
}

/** Cumulative support / resistance accuracy month after month. */
export function AccuracyHistory({ data }: { data: TraderStats['technicalHistory'] }) {
  const W = 600
  const H = 170
  const pad = { l: 8, r: 8, t: 10, b: 26 }
  const X = (i: number) => pad.l + (i / Math.max(1, data.length - 1)) * (W - pad.l - pad.r)
  const Y = (v: number) => pad.t + (1 - v) * (H - pad.t - pad.b)
  const path = (key: 'support' | 'resistance') => {
    let d = ''
    data.forEach((p, i) => {
      const v = p[key]
      if (v == null) return
      d += `${d ? 'L' : 'M'}${X(i).toFixed(1)},${Y(v).toFixed(1)} `
    })
    return d
  }
  const any = data.some((d) => d.support != null || d.resistance != null)
  if (!any) return <div className="py-8 text-center text-base text-muted">No tested level yet</div>
  return (
    <div>
      <svg viewBox={`0 0 ${W} ${H}`} width="100%" height={H} preserveAspectRatio="none" role="img" aria-label="Technical accuracy over time">
        {[0, 0.5, 1].map((g) => (
          <line key={g} x1={pad.l} x2={W - pad.r} y1={Y(g)} y2={Y(g)} stroke="#e5e7eb" strokeDasharray={g === 0.5 ? '4 4' : undefined} vectorEffect="non-scaling-stroke" />
        ))}
        <path d={path('resistance')} fill="none" stroke="#059669" strokeWidth="3" strokeLinejoin="round" vectorEffect="non-scaling-stroke" />
        <path d={path('support')} fill="none" stroke="#dc2626" strokeWidth="3" strokeLinejoin="round" vectorEffect="non-scaling-stroke" />
      </svg>
      <div className="mt-1 flex justify-between text-xs text-muted">
        <span>{data[0]?.label}</span>
        <span>50 % line dashed</span>
        <span>{data[data.length - 1]?.label}</span>
      </div>
      <div className="mt-3 flex gap-5 text-base font-semibold">
        <span className="flex items-center gap-2"><span className="h-1.5 w-6 rounded-full bg-buy" />Resistances</span>
        <span className="flex items-center gap-2"><span className="h-1.5 w-6 rounded-full bg-sell" />Supports</span>
      </div>
    </div>
  )
}

export function TechnicalPerformance({ stats }: { stats: TraderStats }) {
  const t = stats.technical
  const need = TECH_METHOD.params.officialMinTests
  const byKey = new Map(t.perLevel.map((l) => [l.key, l]))
  const pairs: [LevelStat, LevelStat][] = (['1', '2', '3'] as const).map((n) => [byKey.get(`r${n}`)!, byKey.get(`s${n}`)!])
  return (
    <section aria-label="Technical performance" data-testid="technical-performance">
      <div className="rounded-3xl bg-card p-2.5">
        <div className="flex items-center justify-between px-2 pb-1.5 pt-1">
          <span className="text-sm font-medium text-muted">Technical Score</span>
          <span className={cx('rounded-full px-2.5 py-0.5 text-sm font-semibold', t.official ? 'bg-buy-soft text-buy' : 'bg-amber-50 text-amber-700')}>{t.official ? 'Official' : 'Provisional'}</span>
        </div>
        <div className="rounded-2xl bg-white px-4 py-4">
          <div className="flex items-baseline gap-2" data-testid="technical-score">
            <span className={cx('price-main', !t.eligibleTests && 'text-gray-400')}>{t.eligibleTests ? formatNumber(t.score, 1) : '—'}</span>
            <span className="text-xl font-semibold text-muted">/ 100</span>
          </div>
          <p className="mt-1 text-base text-muted">
            {t.official ? `${t.eligibleTests} eligible level tests · methodology ${t.methodVersion}` : `${t.eligibleTests} of ${need} eligible level tests needed for an official score`}
          </p>
          <div className="mt-4 space-y-3">
            <Component label="Reaction strength" value={t.reaction} />
            <Component label="Placement precision" value={t.precision} />
            <Component label="Difficulty" value={t.difficulty} />
            <Component label="Consistency" value={t.consistency} />
            <Component label="Level coverage" value={t.coverage} />
          </div>
        </div>
      </div>

      <div className="mt-4 grid grid-cols-2 gap-3" data-testid="level-accuracy">
        {pairs.flat().map((l) => (
          <AccuracyCard key={l.key} label={`${l.key.toUpperCase()} accuracy`} value={l.accuracy} good={l.validated} bad={l.broken} testId={`acc-${l.key}`} />
        ))}
      </div>

      <div className="mt-4 grid grid-cols-2 gap-3" data-testid="level-counts">
        <CountCard label="Levels published" value={formatNumber(t.published)} />
        <CountCard label="Levels tested" value={formatNumber(t.tested)} sub="reached" />
        <CountCard label="Levels validated" value={formatNumber(t.validated)} tone="buy" sub="bounce / rejection" />
        <CountCard label="Levels broken" value={formatNumber(t.broken)} tone="sell" />
        <CountCard label="Untested" value={formatNumber(t.untested)} tone="gray" sub="never reached" />
        <CountCard label="Unresolved" value={formatNumber(t.unresolved)} tone="gray" sub="ambiguous / no data" />
        <CountCard label="Level coverage" value={pct(t.coverage)} sub="tested ÷ published" />
        <CountCard label="Pending" value={formatNumber(t.pending)} tone="gray" sub="still active" />
      </div>
    </section>
  )
}
