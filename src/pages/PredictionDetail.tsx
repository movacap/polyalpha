import { useMemo, useState } from 'react'
import { Link, useNavigate, useParams } from 'react-router-dom'
import { LEVEL_KEYS, canonicalPayload } from '../../supabase/functions/_shared/validation'
import { PredictionChart, type ChartLevel } from '../components/PredictionChart'
import { Avatar, BigPrice, Button, Card, Empty, MockBadge, PageHeader, Pct, ProgressBar, StatusBadge, cx } from '../components/ui'
import { getMarket } from '../data/markets'
import { getLivePrice, getSeries } from '../data/prices'
import { CURRENT_USER_ID, getTrader } from '../data/traders'
import { evaluate, evaluateLevelsOf } from '../lib/evaluations'
import type { LevelEvaluation, LevelStatus } from '../../supabase/functions/_shared/levelEngine'
import { formatDate, formatDateTime, formatDuration, formatMarketPrice, formatNumber } from '../lib/format'
import { timeframeDisplay } from '../lib/timeframes'
import { sha256Hex, useApp, useLiveTick } from '../store/AppStore'
import type { Market, Prediction } from '../types'
import type { Evaluation } from '../lib/tracking'

type LadderTone = 'res' | 'sup' | 'buy' | 'sell' | 'ref'
interface LadderRow {
  key: string
  label: string
  value: number
  tone: LadderTone
  note?: string
  isTarget?: boolean
  tech?: LevelEvaluation
}

export const STATUS_LABEL: Record<LevelStatus, string> = {
  pending: 'Pending',
  touched: 'Touched',
  validated: 'Validated ✓',
  broken: 'Broken ✕',
  untested: 'Untested',
  unresolved: 'Unresolved',
}
const STATUS_CHIP: Record<LevelStatus, string> = {
  pending: 'bg-gray-100 text-gray-600',
  touched: 'bg-amber-50 text-amber-700',
  validated: 'bg-buy text-white',
  broken: 'bg-sell text-white',
  untested: 'bg-gray-100 text-gray-500',
  unresolved: 'bg-gray-100 text-gray-500',
}

function techNote(l: LevelEvaluation, side: 'res' | 'sup'): string {
  const word = side === 'res' ? 'Rejection' : 'Bounce'
  switch (l.status) {
    case 'validated': return `${word} confirmed ${formatDateTime(l.reactionAt!)}${l.wasBroken ? ` · broken later ${formatDateTime(l.brokenAt!)}` : ''}`
    case 'broken': return `Broken ${formatDateTime(l.brokenAt!)}`
    case 'touched': return `Touched ${formatDateTime(l.firstTouchAt!)} · awaiting confirmation`
    case 'pending': return 'Not tested yet'
    case 'untested': return 'Expired without being reached'
    case 'unresolved': return l.ambiguous ? 'Ambiguous price action' : l.dataGap ? 'Insufficient market data' : 'No confirmed reaction before expiry'
  }
}

const toneText: Record<LadderTone, string> = { res: 'text-buy', sup: 'text-sell', buy: 'text-buy', sell: 'text-sell', ref: 'text-ink' }
const toneChip: Record<LadderTone, string> = { res: 'bg-buy-soft text-buy', sup: 'bg-sell-soft text-sell', buy: 'bg-buy text-white', sell: 'bg-sell text-white', ref: 'bg-gray-100 text-ink' }

/** R3 … S3 plus reference and target, in strictly descending price order. */
export function buildLadder(p: Prediction, e: Evaluation, tech: LevelEvaluation[] = []): LadderRow[] {
  const techOf = new Map(tech.map((l) => [l.key, l]))
  const rows: LadderRow[] = LEVEL_KEYS.filter((k) => p.levels[k] != null).map((k) => {
    const isTarget = p.targetLevel === k
    const tone: LadderTone = k.startsWith('r') ? 'res' : 'sup'
    const l = techOf.get(k)
    // Target achievement and technical validation are independent.
    const target = isTarget ? (e.targetHit ? `Target hit ${formatDateTime(e.targetHitAt!)}` : 'Target not reached yet') : null
    return {
      key: k,
      label: isTarget ? `${k.toUpperCase()} · TARGET ✓` : k.toUpperCase(),
      value: p.levels[k] as number,
      tone,
      isTarget,
      tech: l,
      note: [target, l ? techNote(l, tone as 'res' | 'sup') : null].filter(Boolean).join(' · '),
    }
  })
  rows.push({ key: 'ref', label: 'Reference', value: p.referencePrice, tone: 'ref' })
  // Simple mode (and legacy Pro predictions) keep an independent target.
  if (!p.targetLevel) rows.push({ key: 'target', label: 'Target', value: p.targetPrice, tone: p.direction === 'BUY' ? 'buy' : 'sell', note: e.targetHit ? `Hit ${formatDateTime(e.targetHitAt!)}` : undefined })
  return rows.sort((a, b) => b.value - a.value)
}

function PriceLadder({ p, e, m }: { p: Prediction; e: Evaluation; m: Market }) {
  return (
    <div className="space-y-2" data-testid="price-ladder">
      {buildLadder(p, e, evaluateLevelsOf(p)).map((r) => (
        <div key={r.key} data-testid={`ladder-${r.key}`} className={cx('rounded-2xl px-4 py-3', r.isTarget ? (p.direction === 'BUY' ? 'bg-buy-soft ring-2 ring-buy' : 'bg-sell-soft ring-2 ring-sell') : 'bg-white')}>
          <div className="flex items-center gap-2">
            <span className={cx('rounded-full px-2.5 py-0.5 text-sm font-bold', r.isTarget ? (p.direction === 'BUY' ? 'bg-buy text-white' : 'bg-sell text-white') : toneChip[r.tone])}>{r.label}</span>
            {r.tech && <span data-testid={`status-${r.key}`} className={cx('ml-auto rounded-full px-2.5 py-0.5 text-sm font-bold', STATUS_CHIP[r.tech.status])}>{STATUS_LABEL[r.tech.status]}</span>}
            {!r.tech && r.note && <span className="text-sm text-muted">{r.note}</span>}
          </div>
          {r.tech && <div className="mt-1 text-sm text-muted">{r.note}{r.tech.touches > 0 && ` · ${r.tech.touches} touch${r.tech.touches > 1 ? 'es' : ''} · max reaction ${formatNumber(r.tech.maxReactionPct * 100, 1)}\u00a0%`}</div>}
          <div className="mt-1 flex flex-wrap items-baseline justify-between gap-x-2">
            <span className={cx('price-secondary', toneText[r.tone])}>{formatMarketPrice(m, r.value)}</span>
            <Pct value={(r.value - p.referencePrice) / p.referencePrice} className="ml-auto text-[15px]" />
          </div>
        </div>
      ))}
    </div>
  )
}

function Metric({ label, value, children }: { label: string; value: string; children?: React.ReactNode }) {
  return (
    <div className="min-w-0 rounded-3xl bg-card px-4 py-3.5">
      <div className="truncate text-sm font-medium text-muted">{label}</div>
      <div className="num mt-1 truncate text-[clamp(17px,4.8vw,30px)] font-bold leading-tight">{value}</div>
      {children}
    </div>
  )
}

export default function PredictionDetail() {
  useLiveTick()
  const { id } = useParams()
  const { allPredictions, state, dispatch, showToast } = useApp()
  const navigate = useNavigate()
  const [verify, setVerify] = useState<'idle' | 'ok' | 'mismatch' | 'mock'>('idle')
  const [levelsOpen, setLevelsOpen] = useState(false)
  const p = allPredictions.find((x) => x.id === id)
  const levelsForChart = useMemo<ChartLevel[]>(() => {
    if (!p) return []
    const e0 = evaluate(p)
    const subscribed0 = state.subscriptions.includes(p.authorId) || p.authorId === CURRENT_USER_ID
    const locked0 = p.premium && e0.status === 'active' && !subscribed0
    const ref: ChartLevel = { key: 'Ref', price: p.referencePrice, kind: 'ref' }
    if (locked0) return [ref]
    const tech = new Map(evaluateLevelsOf(p).map((l) => [l.key, l]))
    const lv: ChartLevel[] = LEVEL_KEYS.filter((k) => p.levels[k] != null).map((k) => ({
      key: p.targetLevel === k ? `${k.toUpperCase()} · TARGET` : k.toUpperCase(),
      price: p.levels[k] as number,
      kind: (k.startsWith('r') ? 'res' : 'sup') as ChartLevel['kind'],
      status: tech.get(k)?.status,
      reactionAt: tech.get(k)?.reactionAt ?? null,
      brokenAt: tech.get(k)?.status === 'broken' ? tech.get(k)?.brokenAt ?? null : null,
      isTarget: p.targetLevel === k,
    }))
    // Pro: the target is one of the levels (highlighted), never a separate line.
    return p.targetLevel ? [...lv, ref] : [...lv, ref, { key: 'Target', price: p.targetPrice, kind: 'target', touched: e0.targetHit, isTarget: true }]
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [p?.id, state.subscriptions])
  if (!p) return <div><PageHeader title="Prediction" back="/" /><Empty title="Prediction not found" /></div>
  const m = getMarket(p.marketSymbol)
  const t = getTrader(p.authorId)
  const e = evaluate(p)
  const subscribed = state.subscriptions.includes(p.authorId) || p.authorId === CURRENT_USER_ID
  const locked = p.premium && e.status === 'active' && !subscribed
  const bullish = p.direction === 'BUY'
  const pctOf = (v: number) => (v - p.referencePrice) / p.referencePrice
  const now = Date.now()

  const runVerify = async () => {
    if (p.authorId !== CURRENT_USER_ID) return setVerify('mock')
    const h = await sha256Hex(canonicalPayload({ ...p, authorId: p.authorId }))
    setVerify(h === p.fingerprint ? 'ok' : 'mismatch')
  }

  return (
    <div className="space-y-3 pb-4">
      {/* 1. Asset, direction, timeframe, status */}
      <header className="sticky top-0 z-20 -mx-4 flex items-center gap-3 bg-white/90 px-4 pb-2 pt-3 backdrop-blur">
        <button type="button" onClick={() => navigate(-1)} aria-label="Back" className="flex h-11 w-11 shrink-0 items-center justify-center rounded-full bg-card text-xl">‹</button>
        <div className="min-w-0 flex-1">
          <h1 className="truncate text-[clamp(28px,8.6vw,36px)] font-bold leading-[1.1] tracking-tight">{m.name}</h1>
          <div className="mt-1 flex min-w-0 items-center gap-2 text-sm text-muted">
            <span className="truncate">{m.icon ? `${m.icon} ` : ''}{m.symbol} · {p.mode === 'pro' ? 'Pro' : 'Simple'} prediction</span>
            <span className="shrink-0"><StatusBadge status={e.status} /></span>
          </div>
        </div>
      </header>

      {/* 2. Trader and timestamp */}
      {t && (
        <div className="flex items-center gap-3">
          <Link to={`/t/${t.handle}`} className="flex min-w-0 flex-1 items-center gap-3">
            <Avatar name={t.displayName} color={t.avatarColor} ai={t.kind === 'ai'} size={40} />
            <div className="min-w-0">
              <div className="truncate text-base font-semibold">{t.displayName}</div>
              <div className="truncate text-sm text-muted">Published {formatDateTime(p.publishedAt)} · 🔒 Locked</div>
            </div>
          </Link>
          <MockBadge />
        </div>
      )}

      {/* 3. Current price */}
      <div className="rounded-3xl bg-card p-2">
        <div className="px-3 pb-1 pt-1 text-sm font-medium text-muted">{e.status === 'active' ? 'Current price' : 'Final price'}</div>
        <div className="rounded-2xl bg-white px-3.5 py-2.5">
          <BigPrice price={formatMarketPrice(m, e.currentPrice)} pct={pctOf(e.currentPrice)} />
        </div>
      </div>

      {/* 4. Target price */}
      <div className={cx('rounded-3xl p-2', locked ? 'bg-card' : bullish ? 'bg-buy-soft' : 'bg-sell-soft')}>
        <div className="px-3 pb-1 pt-1 text-sm font-medium text-muted">Price target{p.targetLevel && !locked ? ` · ${p.targetLevel.toUpperCase()}` : ''}</div>
        <div className="rounded-2xl bg-white px-3.5 py-2.5">
          {locked ? (
            <div className="flex items-center justify-between gap-3">
              <span className="price-main select-none text-gray-300" aria-label="Hidden for non-subscribers">🔒 ••••••</span>
              {t && <Link to={`/t/${t.handle}/subscribe`} className="shrink-0 text-base font-semibold text-buy">🔒 Subscribe</Link>}
            </div>
          ) : (
            <BigPrice price={formatMarketPrice(m, p.targetPrice)} pct={pctOf(p.targetPrice)} tone={bullish ? 'buy' : 'sell'} />
          )}
        </div>
      </div>

      {/* Direction and locked prediction timeframe */}
      <HeaderCards p={p} locked={locked} />

      {/* 5. Interactive chart */}
      <PredictionChart
        market={m}
        series={getSeries(p.marketSymbol)}
        livePrice={e.status === 'active' ? getLivePrice(p.marketSymbol) : null}
        now={now}
        publishedAt={Date.parse(p.publishedAt)}
        expiresAt={Date.parse(p.expiresAt)}
        direction={locked ? null : p.direction}
        levels={levelsForChart}
      />

      {/* 6. Reference + time remaining */}
      <div className="grid grid-cols-2 gap-3">
        <Metric label="Reference price" value={formatMarketPrice(m, p.referencePrice)} />
        <Metric label={e.status === 'active' ? 'Time remaining' : 'Expired on'} value={e.status === 'active' ? formatDuration(e.timeRemainingMs) : formatDate(p.expiresAt)} />
      </div>

      {locked ? (
        <Card className="p-5 text-center">
          <div className="text-lg font-bold">🔒 Subscriber-only while active</div>
          <p className="mt-1 text-base text-muted">Target, supports, resistances and progress are revealed to subscribers in real time, and to everyone once the prediction resolves.</p>
          {t && <Link to={`/t/${t.handle}/subscribe`} className="mt-4 block"><Button size="xl">Subscribe to {t.displayName}</Button></Link>}
        </Card>
      ) : (
        <>
          {/* 7. Progress */}
          <div className="grid grid-cols-2 gap-3">
            <Metric label="Target progress" value={`${formatNumber(Math.round(e.progress * 100))} %`}>
              <div className="mt-2.5"><ProgressBar value={e.progress} /></div>
            </Metric>
            <Metric label="Best progress" value={`${formatNumber(Math.round(e.maxProgress * 100))} %`}>
              <div className="mt-2.5"><ProgressBar value={e.maxProgress} /></div>
            </Metric>
          </div>

          <div className="grid grid-cols-2 gap-3">
            <Outcome label="Target hit" value={e.targetHit ? 'Yes' : e.status === 'active' ? 'Not yet' : 'No'} good={e.targetHit ? true : e.status === 'active' ? null : false} />
            <Outcome label="Direction at expiry" value={e.directionCorrect == null ? 'Pending' : e.directionCorrect ? 'Correct' : 'Wrong'} good={e.directionCorrect} />
          </div>

          {/* 8. Price levels (expandable) */}
          <div className="rounded-3xl bg-card p-2">
            <button type="button" aria-expanded={levelsOpen} onClick={() => setLevelsOpen((o) => !o)} className="flex min-h-[60px] w-full items-center justify-between rounded-2xl px-3 text-lg font-semibold">
              Price levels
              <span className={cx('text-2xl text-muted transition-transform', levelsOpen && 'rotate-180')} aria-hidden>⌄</span>
            </button>
            {levelsOpen && <div className="pt-1"><PriceLadder p={p} e={e} m={m} /></div>}
          </div>
        </>
      )}

      <div className="rounded-3xl bg-card p-2">
        <div className="px-3 pb-1 pt-1.5 text-sm font-medium text-muted">Proof of publication</div>
        <div className="rounded-2xl bg-white px-4 py-3">
          <p className="text-base">Locked on {formatDateTime(p.publishedAt)}. No retroactive change is possible.</p>
          <div className="mt-2 break-all font-mono text-sm text-muted">SHA-256 {p.fingerprint}</div>
          {verify === 'ok' && <p className="mt-2 text-base font-semibold text-buy">✓ Fingerprint matches the locked payload.</p>}
          {verify === 'mismatch' && <p className="mt-2 text-base font-semibold text-sell">✗ Fingerprint mismatch.</p>}
          {verify === 'mock' && <p className="mt-2 text-base text-muted">Seeded demo predictions carry a simulated fingerprint. Predictions you publish carry a real SHA-256.</p>}
        </div>
      </div>

      <div className="space-y-3 pt-1">
        <Button size="xl" onClick={runVerify}>Verify fingerprint</Button>
        <Button size="xl" variant="secondary" onClick={() => {
          dispatch({ type: 'report', report: { id: `r-${Date.now()}`, targetType: 'prediction', targetId: p.id, reason: 'Reported by a user from the prediction page', reporter: '@you', createdAt: new Date().toISOString(), status: 'open' } })
          showToast('Thanks. Our team will review this prediction.')
        }}>Report this prediction</Button>
      </div>
    </div>
  )
}

function Outcome({ label, value, good }: { label: string; value: string; good: boolean | null }) {
  return (
    <div className="min-w-0 rounded-3xl bg-card px-4 py-3.5">
      <div className="truncate text-sm font-medium text-muted">{label}</div>
      <div className={cx('mt-1 text-[clamp(20px,5.8vw,26px)] font-bold', good == null ? 'text-ink' : good ? 'text-buy' : 'text-sell')}>{value}</div>
    </div>
  )
}

function HeaderCards({ p, locked }: { p: Prediction; locked: boolean }) {
  const buy = p.direction === 'BUY'
  const tf = timeframeDisplay(p.timeframe, p.publishedAt, p.expiresAt)
  const card = 'flex h-[90px] min-w-0 flex-col justify-between rounded-3xl p-[14px]'
  const value = 'truncate text-[clamp(22px,7vw,28px)] font-bold leading-none'
  return (
    <div className="grid grid-cols-2 gap-3" data-testid="header-cards">
      {locked ? (
        <div className={cx(card, 'bg-card text-muted')} data-testid="direction-card" aria-label="Direction: premium">
          <div className="text-sm font-medium">Direction</div>
          <span className={value}>🔒 Premium</span>
        </div>
      ) : (
        <div className={cx(card, buy ? 'bg-buy-soft text-buy' : 'bg-sell-soft text-sell')} data-testid="direction-card" aria-label={`Direction: ${p.direction}`}>
          <div className="text-sm font-medium opacity-80">Direction</div>
          <div className="flex items-center gap-1.5">
            <svg width="24" height="24" viewBox="0 0 24 24" fill="none" stroke="currentColor" strokeWidth="2.8" strokeLinecap="round" strokeLinejoin="round" aria-hidden className="shrink-0">
              {buy ? <path d="M7 17 17 7M8 7h9v9" /> : <path d="M7 7l10 10M17 8v9H8" />}
            </svg>
            <span className={value}>{p.direction}</span>
          </div>
        </div>
      )}
      <div className={cx(card, 'bg-card text-ink')} data-testid="timeframe-card">
        <div className="text-sm font-medium text-muted">Timeframe</div>
        <div className={value}>{tf.long}</div>
      </div>
    </div>
  )
}
