import { useMemo, useState } from 'react'
import { Link, useParams, useSearchParams } from 'react-router-dom'
import { CONSENSUS_METHOD, GROUP_LABEL, HORIZON_LABEL, HORIZON_LONG, type ConsensusHorizon, type ConsensusLevel, type ConsensusMode, type ConsensusSnapshot, type TraderGroup } from '../../supabase/functions/_shared/consensus'
import type { LevelKey } from '../../supabase/functions/_shared/validation'
import { ConsensusChart, type ConsensusLine } from '../components/ConsensusChart'
import { CONFIDENCE_LABEL, EvolutionChart, GroupPicker, HorizonPicker, pct0, ProLock, SentimentBar, signedPct } from '../components/ConsensusUI'
import { Avatar, BigPrice, Button, Empty, MockBadge, PageHeader, SectionTitle, Toggle, cx } from '../components/ui'
import { getCommunityTrader } from '../data/community'
import { MARKETS, getMarket } from '../data/markets'
import { MOCK_NOW, getLiveChange, getLivePrice, getSeries } from '../data/prices'
import { getTrader } from '../data/traders'
import { CONSENSUS_HORIZONS, currentRanks, history, historyStep, sentimentChanges, snapshot } from '../lib/consensus'
import { accessFrom, redact, type ConsensusView } from '../lib/consensusAccess'
import { formatDate, formatDateTime, formatMarketPrice, formatNumber } from '../lib/format'
import { useApp, useLiveTick, type AlertKind, type ConsensusAlert } from '../store/AppStore'
import type { Market } from '../types'

const LEVEL_ORDER: LevelKey[] = ['r3', 'r2', 'r1', 's1', 's2', 's3']
const STRENGTH_LABEL = { weak: 'Weak', moderate: 'Moderate', strong: 'Strong' } as const

function Section({ title, children, testId }: { title: string; children: React.ReactNode; testId?: string }) {
  return (
    <section className="mt-6" data-testid={testId}>
      <SectionTitle>{title}</SectionTitle>
      <div className="rounded-3xl bg-card p-2.5">{children}</div>
    </section>
  )
}

function SentimentCards({ v }: { v: ConsensusView }) {
  return (
    <>
      <div className="grid grid-cols-2 gap-3">
        <div className="rounded-3xl bg-buy-soft px-4 py-4 text-buy" data-testid="consensus-buy">
          <div className="text-base font-bold">BUY</div>
          <div className="num text-[clamp(36px,11vw,44px)] font-bold leading-tight">{pct0(v.bullishPct)}</div>
          <div className="text-sm font-medium opacity-80">Bullish traders</div>
        </div>
        <div className="rounded-3xl bg-sell-soft px-4 py-4 text-sell" data-testid="consensus-sell">
          <div className="text-base font-bold">SELL</div>
          <div className="num text-[clamp(36px,11vw,44px)] font-bold leading-tight">{pct0(v.bearishPct)}</div>
          <div className="text-sm font-medium opacity-80">Bearish traders</div>
        </div>
      </div>
      <div className="mt-3"><SentimentBar bullish={v.bullishPct} /></div>
    </>
  )
}

function TargetField({ m, v, horizon, price }: { m: Market; v: ConsensusView; horizon: ConsensusHorizon; price: number }) {
  const full = v.target && 'p25' in v.target ? v.target : null
  // Expected move relative to the current price displayed above, not the snapshot's reference.
  const move = v.target ? v.target.median / price - 1 : null
  return (
    <section className="mt-4 rounded-3xl bg-card p-2.5" data-testid="consensus-target">
      <div className="rounded-2xl bg-white px-5 py-5">
        <div className="text-base font-medium text-muted">Consensus price target · {HORIZON_LONG[horizon]}</div>
        {v.target ? (
          <>
            <div className="mt-1 flex flex-wrap items-baseline justify-between gap-x-3">
              <span className="num text-[clamp(30px,9vw,40px)] font-bold leading-tight">{formatMarketPrice(m, v.target.median)}</span>
              {move != null && <span className={cx('num ml-auto text-lg font-bold', move >= 0 ? 'text-buy' : 'text-sell')}>{signedPct(move)}</span>}
            </div>
            <div className="text-sm text-muted">{v.mode === 'weighted' ? 'Weighted median' : 'Median'} of eligible targets · expected move from the current price {formatMarketPrice(m, price)}</div>
          </>
        ) : (
          <div className="mt-2"><ProLock compact body="Consensus targets are part of Consensus Pro." /></div>
        )}
      </div>
      {full && (
        <div className="mt-2 grid grid-cols-2 gap-2">
          <Mini label="Likely range (25–75 %)" value={`${formatMarketPrice(m, full.p25)} – ${formatMarketPrice(m, full.p75)}`} wide />
          <Mini label="Bull target (median)" value={full.bullMedian == null ? '—' : formatMarketPrice(m, full.bullMedian)} tone="buy" />
          <Mini label="Bear target (median)" value={full.bearMedian == null ? '—' : formatMarketPrice(m, full.bearMedian)} tone="sell" />
          <Mini label="Average target" value={formatMarketPrice(m, full.mean)} />
          <Mini label="Eligible predictions" value={formatNumber(v.eligiblePredictions)} />
        </div>
      )}
      <div className="mt-2 grid grid-cols-3 gap-2">
        <Mini label="Traders" value={formatNumber(v.traders)} />
        <Mini label="Timeframe" value={HORIZON_LABEL[horizon]} />
        <Mini label="Confidence" value={CONFIDENCE_LABEL[v.confidence.level]} />
      </div>
      <p className="px-2 pb-1 pt-3 text-sm text-muted">Collective sentiment of {GROUP_LABEL[v.group].toLowerCase()}, not a guaranteed forecast or investment advice. Updated {formatDateTime(v.t)} · {v.version}.</p>
    </section>
  )
}

function Mini({ label, value, tone, wide }: { label: string; value: string; tone?: 'buy' | 'sell'; wide?: boolean }) {
  return (
    <div className={cx('min-w-0 rounded-2xl bg-white px-3 py-2.5', wide && 'col-span-2')}>
      <div className="truncate text-sm text-muted">{label}</div>
      <div className={cx('num truncate text-lg font-bold', tone === 'buy' && 'text-buy', tone === 'sell' && 'text-sell')}>{value}</div>
    </div>
  )
}

function LevelRow({ m, k, l, price }: { m: Market; k: LevelKey; l: ConsensusLevel | null; price: number }) {
  const res = k.startsWith('r')
  const dist = l ? l.price / price - 1 : 0
  return (
    <li className="flex items-center gap-3 rounded-2xl bg-white px-4 py-3" data-testid={`clevel-${k}`}>
      <span className={cx('flex h-11 w-11 shrink-0 items-center justify-center rounded-xl text-base font-bold', res ? 'bg-buy-soft text-buy' : 'bg-sell-soft text-sell')}>{k.toUpperCase()}</span>
      {l ? (
        <div className="min-w-0 flex-1">
          <div className="flex items-baseline justify-between gap-2">
            <span className="num text-xl font-bold">{formatMarketPrice(m, l.price)}</span>
            <span className={cx('num text-sm font-semibold', dist >= 0 ? 'text-buy' : 'text-sell')}>{signedPct(dist)}</span>
          </div>
          <div className="text-sm text-muted">
            {formatNumber(l.contributors)} contributors · {STRENGTH_LABEL[l.strength]} · validation {l.validationRate == null ? 'n/a' : pct0(l.validationRate)}
          </div>
        </div>
      ) : (
        <div className="flex-1 text-base text-muted">Insufficient data</div>
      )}
    </li>
  )
}

function Distribution({ d }: { d: ConsensusSnapshot['distribution'] }) {
  const max = Math.max(1e-9, ...d.map((b) => b.buy + b.sell))
  return (
    <div className="rounded-2xl bg-white px-4 py-4" data-testid="consensus-distribution">
      <ul className="space-y-1.5">
        {d.map((b) => (
          <li key={b.label} className="flex items-center gap-3">
            <span className="num w-24 shrink-0 text-right text-sm text-muted">{b.label}</span>
            <span className="flex h-5 flex-1 overflow-hidden rounded-full bg-card">
              <span className="h-full bg-sell" style={{ width: `${(b.sell / max) * 100}%` }} />
              <span className="h-full bg-buy" style={{ width: `${(b.buy / max) * 100}%` }} />
            </span>
            <span className="num w-12 shrink-0 text-right text-sm font-semibold">{pct0(b.buy + b.sell)}</span>
          </li>
        ))}
      </ul>
      <p className="mt-3 text-sm text-muted">Share of the consensus weight by expected move of each target versus the price at snapshot time. Green: bullish targets, red: bearish targets.</p>
    </div>
  )
}

function HumanAi({ v }: { v: ConsensusView }) {
  const rows = [
    { name: 'Human traders', d: v.human! },
    { name: 'AI traders', d: v.ai! },
  ]
  const gap = v.human?.bullishPct != null && v.ai?.bullishPct != null ? v.human.bullishPct - v.ai.bullishPct : null
  return (
    <div className="space-y-2" data-testid="consensus-human-ai">
      {rows.map((r) => (
        <div key={r.name} className="rounded-2xl bg-white px-4 py-3">
          <div className="flex items-baseline justify-between">
            <span className="text-base font-semibold">{r.name}</span>
            <span className="text-sm text-muted">{formatNumber(r.d.traders)} traders</span>
          </div>
          {r.d.bullishPct == null ? (
            <div className="mt-1 text-base text-muted">Insufficient data</div>
          ) : (
            <>
              <div className="mt-1 flex justify-between text-lg font-bold"><span className="num text-buy">BUY {pct0(r.d.bullishPct)}</span><span className="num text-sell">SELL {pct0(1 - r.d.bullishPct)}</span></div>
              <div className="mt-2"><SentimentBar bullish={r.d.bullishPct} height="h-2" /></div>
            </>
          )}
        </div>
      ))}
      {gap != null && <p className="px-2 text-sm text-muted">Divergence: humans are {formatNumber(Math.abs(gap) * 100, 0)} point{Math.round(Math.abs(gap) * 100) === 1 ? '' : 's'} {gap >= 0 ? 'more' : 'less'} bullish than AI traders.</p>}
    </div>
  )
}

function Changes({ q }: { q: { asset: string; horizon: ConsensusHorizon; group: TraderGroup; mode: ConsensusMode } }) {
  const c = useMemo(() => sentimentChanges(q), [q.asset, q.horizon, q.group, q.mode]) // eslint-disable-line react-hooks/exhaustive-deps
  const cols = [
    { label: 'Now', s: c.now },
    { label: 'Yesterday', s: c.yesterday },
    { label: '7 days ago', s: c.weekAgo },
  ]
  return (
    <div className="grid grid-cols-3 gap-2" data-testid="consensus-changes">
      {cols.map(({ label, s }) => (
        <div key={label} className="rounded-2xl bg-white px-3 py-3">
          <div className="text-sm text-muted">{label}</div>
          {s.status === 'ok' ? (
            <>
              <div className="num text-xl font-bold text-buy">{pct0(s.bullishPct)}</div>
              <div className="num text-sm text-muted">{formatNumber(s.traders)} traders</div>
            </>
          ) : (
            <div className="text-sm text-muted">Insufficient data</div>
          )}
        </div>
      ))}
    </div>
  )
}

function Evolution({ m, q }: { m: Market; q: { asset: string; horizon: ConsensusHorizon; group: TraderGroup; mode: ConsensusMode } }) {
  const step = historyStep(q.horizon)
  const data = useMemo(() => {
    const main = history(q, 14, step)
    const other = history({ ...q, mode: q.mode === 'weighted' ? 'community' : 'weighted' }, 14, step)
    const top = history({ ...q, group: 'top10pct' }, 14, step)
    const all = history({ ...q, group: 'all' }, 14, step)
    return { main, other, top, all }
  }, [q.asset, q.horizon, q.group, q.mode, step]) // eslint-disable-line react-hooks/exhaustive-deps
  const labels = [formatDate(data.main[0].t), 'Now']
  const ok = (s: ConsensusSnapshot) => s.status === 'ok'
  const bull = (xs: ConsensusSnapshot[]) => xs.map((s) => (ok(s) ? s.bullishPct : null))
  return (
    <div className="space-y-2" data-testid="consensus-evolution">
      <Changes q={q} />
      <Chart title="Bullish vs bearish">
        <EvolutionChart labels={labels} domain={[0, 1]} format={(v) => pct0(v)} series={[{ name: 'Bullish', color: '#059669', values: bull(data.main) }, { name: 'Bearish', color: '#dc2626', values: data.main.map((s) => (ok(s) ? s.bearishPct : null)) }]} />
      </Chart>
      <Chart title="Consensus target">
        <EvolutionChart labels={labels} format={(v) => formatMarketPrice(m, v)} series={[{ name: 'Target', color: '#111827', values: data.main.map((s) => s.target?.median ?? null) }, { name: 'Price at snapshot', color: '#9ca3af', dashed: true, values: data.main.map((s) => s.referencePrice) }]} />
      </Chart>
      <Chart title="Participation">
        <EvolutionChart labels={labels} format={(v) => formatNumber(v)} series={[{ name: 'Traders', color: '#111827', values: data.main.map((s) => s.traders) }]} />
      </Chart>
      <Chart title="Human vs AI (bullish share)">
        <EvolutionChart labels={labels} domain={[0, 1]} format={(v) => pct0(v)} series={[{ name: 'Human', color: '#059669', values: data.main.map((s) => s.human.bullishPct) }, { name: 'AI', color: '#2563eb', dashed: true, values: data.main.map((s) => s.ai.bullishPct) }]} />
      </Chart>
      <Chart title="Weighted vs community (bullish share)">
        <EvolutionChart labels={labels} domain={[0, 1]} format={(v) => pct0(v)} series={[{ name: q.mode === 'weighted' ? 'Weighted' : 'Community', color: '#111827', values: bull(data.main) }, { name: q.mode === 'weighted' ? 'Community' : 'Weighted', color: '#9ca3af', dashed: true, values: bull(data.other) }]} />
      </Chart>
      <Chart title="Top 10 % vs all traders (bullish share)">
        <EvolutionChart labels={labels} domain={[0, 1]} format={(v) => pct0(v)} series={[{ name: 'Top 10 %', color: '#059669', values: bull(data.top) }, { name: 'All traders', color: '#9ca3af', dashed: true, values: bull(data.all) }]} />
      </Chart>
      <p className="px-2 text-sm text-muted">Each point is a stored snapshot, one every {formatNumber(step / 3600_000)} h. Snapshots are never recalculated with later data.</p>
    </div>
  )
}

function Chart({ title, children }: { title: string; children: React.ReactNode }) {
  return (
    <div className="rounded-2xl bg-white px-4 py-4">
      <div className="mb-2 text-base font-semibold">{title}</div>
      {children}
    </div>
  )
}

function TopContributors({ m, v }: { m: Market; v: ConsensusView }) {
  const ranks = currentRanks().ranks
  if (!v.top?.length) return <div className="rounded-2xl bg-white px-4 py-4 text-base text-muted">Insufficient data</div>
  return (
    <ul className="space-y-2" data-testid="consensus-top">
      {v.top.slice(0, 10).map((t) => {
        const main = getTrader(t.traderId)
        const c = main ? null : getCommunityTrader(t.traderId)
        const name = main?.displayName ?? c?.displayName ?? 'Trader'
        const ai = (main?.kind ?? c?.kind) === 'ai'
        const rank = ranks.get(t.traderId)
        const body = (
          <>
            <Avatar name={name} color={main?.avatarColor ?? '#6b7280'} size={40} ai={ai} />
            <div className="min-w-0 flex-1">
              <div className="truncate text-base font-semibold">{name}</div>
              <div className="text-sm text-muted">{rank ? `#${formatNumber(rank)} · ` : ''}{ai ? 'AI' : 'Human'} · weight {formatNumber(t.share * 100, 1)} %</div>
            </div>
            <div className="text-right">
              <div className={cx('text-sm font-bold', t.direction === 'BUY' ? 'text-buy' : 'text-sell')}>{t.direction}</div>
              <div className="num text-base font-semibold">{formatMarketPrice(m, t.target)}</div>
            </div>
          </>
        )
        return (
          <li key={t.traderId}>
            {main ? <Link to={`/t/${main.handle}`} className="flex items-center gap-3 rounded-2xl bg-white px-4 py-3 hover:bg-gray-50">{body}</Link> : <div className="flex items-center gap-3 rounded-2xl bg-white px-4 py-3">{body}</div>}
          </li>
        )
      })}
    </ul>
  )
}

const ALERT_KINDS: { id: AlertKind; label: string; threshold?: string; def?: number }[] = [
  { id: 'bullish_above', label: 'Bullish sentiment above', threshold: '%', def: 70 },
  { id: 'bearish_above', label: 'Bearish sentiment above', threshold: '%', def: 70 },
  { id: 'direction_change', label: 'Consensus direction changes' },
  { id: 'target_change', label: 'Consensus target moves by', threshold: '%', def: 2 },
  { id: 'top_traders_strong', label: 'Top traders become strongly bullish or bearish' },
  { id: 'human_ai_divergence', label: 'Human and AI consensus diverge by', threshold: 'points', def: 20 },
  { id: 'level_reached', label: 'Price reaches a consensus level' },
  { id: 'level_validated_broken', label: 'A consensus level is validated or broken' },
]

function Alerts({ asset, horizon }: { asset: string; horizon: ConsensusHorizon }) {
  const { state, dispatch, showToast } = useApp()
  const [kind, setKind] = useState<AlertKind>('bullish_above')
  const def = ALERT_KINDS.find((k) => k.id === kind)!
  const [threshold, setThreshold] = useState<number>(70)
  const [channels, setChannels] = useState({ inApp: true, email: false, push: false })
  const [frequency, setFrequency] = useState<ConsensusAlert['frequency']>('instant')
  const mine = state.consensusAlerts.filter((a) => a.asset === asset)
  const add = () => {
    dispatch({
      type: 'alert_add',
      alert: { id: `al-${Date.now().toString(36)}`, asset, horizon, kind, threshold: def.threshold ? threshold : null, channels, frequency, active: true, createdAt: new Date().toISOString(), lastTriggeredAt: null },
    })
    showToast('Alert created')
  }
  return (
    <div className="space-y-2" data-testid="consensus-alerts">
      <div className="rounded-2xl bg-white px-4 py-4">
        <label className="block text-sm font-medium text-muted" htmlFor="alert-kind">Alert me when</label>
        <select id="alert-kind" value={kind} onChange={(e) => { const k = e.target.value as AlertKind; setKind(k); setThreshold(ALERT_KINDS.find((x) => x.id === k)!.def ?? 0) }} className="mt-1 h-12 w-full rounded-2xl bg-card px-3 text-base font-semibold outline-none">
          {ALERT_KINDS.map((k) => <option key={k.id} value={k.id}>{k.label}</option>)}
        </select>
        {def.threshold && (
          <label className="mt-3 flex items-center gap-3">
            <span className="text-base">Threshold</span>
            <input type="number" inputMode="decimal" min={0} max={100} value={threshold} onChange={(e) => setThreshold(Number(e.target.value))} aria-label="Alert threshold" className="num h-12 w-24 rounded-2xl bg-card px-3 text-lg font-bold outline-none" />
            <span className="text-base text-muted">{def.threshold}</span>
          </label>
        )}
        <div className="mt-3 space-y-1">
          {(['inApp', 'email', 'push'] as const).map((ch) => (
            <div key={ch} className="flex h-11 items-center justify-between">
              <span className="text-base">{ch === 'inApp' ? 'In-app' : ch === 'email' ? 'Email' : 'Push'}</span>
              <Toggle label={ch === 'inApp' ? 'In-app' : ch === 'email' ? 'Email' : 'Push'} checked={channels[ch]} onChange={(v) => setChannels({ ...channels, [ch]: v })} />
            </div>
          ))}
        </div>
        <label className="mt-3 block text-sm font-medium text-muted" htmlFor="alert-freq">Frequency</label>
        <select id="alert-freq" value={frequency} onChange={(e) => setFrequency(e.target.value as ConsensusAlert['frequency'])} className="mt-1 h-12 w-full rounded-2xl bg-card px-3 text-base font-semibold outline-none">
          <option value="instant">Instant</option>
          <option value="hourly">Hourly digest</option>
          <option value="daily">Daily digest</option>
        </select>
        <Button size="xl" className="mt-4" onClick={add} disabled={!channels.inApp && !channels.email && !channels.push}>Create alert · {HORIZON_LABEL[horizon]}</Button>
        <p className="mt-2 text-sm text-muted">Email and push delivery start once those channels are connected; in-app alerts work now.</p>
      </div>
      {mine.length > 0 && (
        <ul className="space-y-2">
          {mine.map((a) => (
            <li key={a.id} className="flex items-center gap-3 rounded-2xl bg-white px-4 py-3">
              <div className="min-w-0 flex-1">
                <div className="truncate text-base font-semibold">{ALERT_KINDS.find((k) => k.id === a.kind)?.label}{a.threshold != null ? ` ${a.threshold}` : ''}</div>
                <div className="text-sm text-muted">{HORIZON_LABEL[a.horizon as ConsensusHorizon] ?? a.horizon} · {[a.channels.inApp && 'in-app', a.channels.email && 'email', a.channels.push && 'push'].filter(Boolean).join(', ')} · {a.frequency}</div>
              </div>
              <Toggle label={`Alert ${a.active ? 'on' : 'off'}`} checked={a.active} onChange={(v) => dispatch({ type: 'alert_update', id: a.id, patch: { active: v } })} />
              <button type="button" aria-label="Delete alert" onClick={() => dispatch({ type: 'alert_remove', id: a.id })} className="flex h-11 w-11 items-center justify-center rounded-xl bg-card text-lg">✕</button>
            </li>
          ))}
        </ul>
      )}
    </div>
  )
}

export default function ConsensusDetail() {
  useLiveTick()
  const { symbol = '' } = useParams()
  const [params, setParams] = useSearchParams()
  const { state, allPredictions } = useApp()
  const access = accessFrom(state)
  const known = MARKETS.some((x) => x.symbol === symbol)
  const horizon = (CONSENSUS_HORIZONS as string[]).includes(params.get('h') ?? '') ? (params.get('h') as ConsensusHorizon) : '7d'
  const group = (params.get('g') as TraderGroup) || 'all'
  const mode: ConsensusMode = params.get('mode') === 'weighted' ? 'weighted' : 'community'
  const set = (k: string, v: string) => {
    const next = new URLSearchParams(params)
    next.set(k, v)
    setParams(next, { replace: true })
  }
  const q = { asset: symbol, horizon, group, mode }
  const raw = known ? snapshot(q, allPredictions) : null
  const view = raw ? redact(raw, access) : null
  const targetHistory = useMemo(
    () => (known && access.pro ? history(q, 14, historyStep(horizon)).filter((s) => s.target).map((s) => ({ t: s.t, price: s.target!.median })) : []),
    [symbol, horizon, group, mode, access.pro], // eslint-disable-line react-hooks/exhaustive-deps
  )
  if (!known) return <div className="pt-4"><PageHeader title="Market not found" back="/" /><Empty title="This market is not tracked" /></div>
  const m = getMarket(symbol)
  const price = getLivePrice(symbol)
  const ok = view?.status === 'ok'

  const lines: ConsensusLine[] = []
  if (ok && view.target) lines.push({ key: 'target', label: 'Consensus target', price: view.target.median, color: '#111827', style: 'solid', width: 3 })
  if (ok && view.levels) for (const k of LEVEL_ORDER) { const l = view.levels[k]; if (l) lines.push({ key: k, label: k.toUpperCase(), price: l.price, color: k.startsWith('r') ? '#059669' : '#dc2626', style: l.strength === 'strong' ? 'solid' : 'dashed' }) }
  const full = ok && view.target && 'p25' in view.target ? view.target : null

  return (
    <div className="pt-4">
      <PageHeader back="/" title={<span className="text-[clamp(28px,8.6vw,36px)]">{m.name}</span>} subtitle={`${m.symbol} · PolAlpha Consensus`} />

      <section className="rounded-3xl bg-card p-2.5">
        <div className="rounded-2xl bg-white px-5 py-3">
          <div className="flex items-center justify-between gap-2"><span className="text-sm font-medium text-muted">Current market price</span><MockBadge /></div>
          <BigPrice price={formatMarketPrice(m, price)} pct={getLiveChange(symbol)} />
        </div>
      </section>

      <div className="mt-5"><HorizonPicker value={horizon} onChange={(h) => set('h', h)} /></div>
      <div className="mt-3"><GroupPicker group={group} mode={mode} pro={access.pro} onGroup={(g) => set('g', g)} onMode={(md) => set('mode', md)} /></div>

      {!view ? (
        <div className="mt-4 rounded-3xl bg-card p-2.5">
          <ProLock body={`${GROUP_LABEL[group]}${mode === 'weighted' ? ', performance-weighted' : ''} consensus is part of Consensus Pro ($${state.consensusConfig.monthlyPriceUsd}/month). The community consensus of all traders stays free.`} />
        </div>
      ) : !ok ? (
        <div className="mt-4 rounded-3xl bg-card p-2.5" data-testid="consensus-insufficient">
          <div className="rounded-2xl bg-white px-5 py-6 text-center">
            <div className="text-xl font-bold">Insufficient data</div>
            <p className="mt-1 text-base text-muted">{formatNumber(view.traders)} eligible traders for {HORIZON_LONG[horizon]} in this group. At least {CONSENSUS_METHOD.minTraders} are needed to publish a consensus.</p>
          </div>
        </div>
      ) : (
        <>
          <div className="mt-4"><SentimentCards v={view} /></div>
          <TargetField m={m} v={view} horizon={horizon} price={price} />

          <div className="mt-4">
            <ConsensusChart
              market={m}
              series={getSeries(symbol)}
              livePrice={price}
              now={MOCK_NOW}
              horizonMs={CONSENSUS_METHOD.horizons[horizon]}
              lines={lines}
              range={full ? { low: full.p25, high: full.p75 } : null}
              targetHistory={targetHistory}
            />
          </div>

          <Section title="Consensus support & resistance" testId="consensus-levels">
            {view.levels ? (
              <>
                <ul className="space-y-2">{LEVEL_ORDER.map((k) => <LevelRow key={k} m={m} k={k} l={view.levels![k]} price={price} />)}</ul>
                <p className="px-2 pb-1 pt-3 text-sm text-muted">Weighted median of the levels published by at least {CONSENSUS_METHOD.minLevelContributors} traders, in strict order R3 &gt; R2 &gt; R1 &gt; price &gt; S1 &gt; S2 &gt; S3. Missing levels are never invented.</p>
              </>
            ) : <ProLock body="Consensus support and resistance levels are part of Consensus Pro." />}
          </Section>

          <Section title="Target distribution">{view.distribution ? <Distribution d={view.distribution} /> : <ProLock body="Bullish and bearish target distributions are part of Consensus Pro." />}</Section>
          <Section title="Human vs AI">{view.human ? <HumanAi v={view} /> : <ProLock body="Compare human and AI consensus with Consensus Pro." />}</Section>
          <Section title="Consensus evolution">{access.pro ? <Evolution m={m} q={q} /> : <ProLock body="Sentiment, target and participation history are part of Consensus Pro." />}</Section>
          <Section title="Top contributing traders">{view.top ? <TopContributors m={m} v={view} /> : <ProLock body="See which ranked traders drive the consensus with Consensus Pro." />}</Section>
        </>
      )}

      <Section title="Alerts & subscription">
        {access.pro ? (
          <Alerts asset={symbol} horizon={horizon} />
        ) : (
          <ProLock body={`Weighted consensus, top traders, targets, levels, evolution and alerts for $${state.consensusConfig.monthlyPriceUsd}/month.`} />
        )}
      </Section>

      <p className="mt-6 text-center text-sm text-muted">
        <Link to="/consensus/track-record" className="font-semibold text-buy">Consensus track record</Link> · <Link to="/methodology#consensus" className="font-semibold text-buy">Methodology</Link>
      </p>
    </div>
  )
}
