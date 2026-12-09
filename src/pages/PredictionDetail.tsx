import { useState } from 'react'
import { Link, useParams } from 'react-router-dom'
import { LEVEL_KEYS, canonicalPayload } from '../../supabase/functions/_shared/validation'
import { PriceChart, type ChartLine } from '../components/Charts'
import { Avatar, BigPrice, Button, Card, DirectionPill, Empty, Field, MockBadge, PageHeader, Pct, ProgressBar, StatusBadge, cx } from '../components/ui'
import { getMarket } from '../data/markets'
import { HOUR, getLivePrice, getSeries } from '../data/prices'
import { CURRENT_USER_ID, getTrader } from '../data/traders'
import { evaluate } from '../lib/evaluations'
import { formatDateTime, formatDuration, formatMarketPrice, formatNumber } from '../lib/format'
import { timeframeLabel } from '../lib/timeframes'
import { lowerBound } from '../lib/tracking'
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
}

const toneText: Record<LadderTone, string> = { res: 'text-buy', sup: 'text-sell', buy: 'text-buy', sell: 'text-sell', ref: 'text-ink' }
const toneChip: Record<LadderTone, string> = { res: 'bg-buy-soft text-buy', sup: 'bg-sell-soft text-sell', buy: 'bg-buy text-white', sell: 'bg-sell text-white', ref: 'bg-card text-ink' }

/** R3 … S3 plus reference and target, in strictly descending price order. */
export function buildLadder(p: Prediction, e: Evaluation): LadderRow[] {
  const touched = new Map(e.levels.map((l) => [l.key, l]))
  const rows: LadderRow[] = LEVEL_KEYS.filter((k) => p.levels[k] != null).map((k) => {
    const t = touched.get(k)
    return { key: k, label: k.toUpperCase(), value: p.levels[k] as number, tone: k.startsWith('r') ? 'res' : 'sup', note: t?.touched ? `Touched ${formatDateTime(t.touchedAt!)}` : 'Not touched' }
  })
  rows.push({ key: 'ref', label: 'Reference', value: p.referencePrice, tone: 'ref' })
  rows.push({ key: 'target', label: 'Target', value: p.targetPrice, tone: p.direction === 'BUY' ? 'buy' : 'sell', note: e.targetHit ? `Hit ${formatDateTime(e.targetHitAt!)}` : undefined })
  return rows.sort((a, b) => b.value - a.value)
}

function PriceLadder({ p, e, m }: { p: Prediction; e: Evaluation; m: Market }) {
  return (
    <Card className="space-y-3 p-3">
      <div className="px-2 pt-2 text-sm font-medium text-muted">Price levels</div>
      {buildLadder(p, e).map((r) => (
        <div key={r.key} data-testid={`ladder-${r.key}`} className="rounded-2xl bg-white px-5 py-4">
          <div className="flex items-center justify-between gap-3">
            <span className={cx('rounded-full px-3 py-1 text-sm font-bold', toneChip[r.tone])}>{r.label}</span>
            <Pct value={(r.value - p.referencePrice) / p.referencePrice} className="text-base" />
          </div>
          <div className={cx('price-secondary mt-2', toneText[r.tone])}>{formatMarketPrice(m, r.value)}</div>
          {r.note && <div className="mt-1 text-sm text-muted">{r.note}</div>}
        </div>
      ))}
    </Card>
  )
}

export default function PredictionDetail() {
  useLiveTick()
  const { id } = useParams()
  const { allPredictions, state, dispatch, showToast } = useApp()
  const [verify, setVerify] = useState<'idle' | 'ok' | 'mismatch' | 'mock'>('idle')
  const [chartOpen, setChartOpen] = useState(false)
  const p = allPredictions.find((x) => x.id === id)
  if (!p) return <div><PageHeader title="Prediction" back="/" /><Empty title="Prediction not found" /></div>
  const m = getMarket(p.marketSymbol)
  const t = getTrader(p.authorId)
  const e = evaluate(p)
  const subscribed = state.subscriptions.includes(p.authorId) || p.authorId === CURRENT_USER_ID
  const locked = p.premium && e.status === 'active' && !subscribed
  const bullish = p.direction === 'BUY'
  const pctOf = (v: number) => (v - p.referencePrice) / p.referencePrice

  const chartSeries = () => {
    const start = Date.parse(p.publishedAt)
    const end = Math.min(Date.now(), Date.parse(p.expiresAt))
    const full = getSeries(p.marketSymbol)
    const from = Math.max(0, lowerBound(full, start - (end - start) * 0.15 - HOUR))
    let series = full.slice(from, lowerBound(full, end + 1))
    if (e.status === 'active') series = [...series, { t: Date.now(), p: getLivePrice(p.marketSymbol) }]
    if (series.length > 400) {
      const k = Math.ceil(series.length / 400)
      series = series.filter((_, i) => i % k === 0 || i === series.length - 1)
    }
    return series
  }
  const lines: ChartLine[] = locked
    ? [{ value: p.referencePrice, label: 'Ref', color: '#6b7280', dashed: true }]
    : [
        { value: p.targetPrice, label: 'Target', color: bullish ? '#059669' : '#dc2626' },
        { value: p.referencePrice, label: 'Ref', color: '#6b7280', dashed: true },
        ...LEVEL_KEYS.filter((k) => p.levels[k] != null).map((k) => ({ value: p.levels[k] as number, label: k.toUpperCase(), color: k.startsWith('r') ? '#34d399' : '#f87171', dashed: true })),
      ]

  const runVerify = async () => {
    if (p.authorId !== CURRENT_USER_ID) return setVerify('mock')
    const h = await sha256Hex(canonicalPayload({ ...p, authorId: p.authorId }))
    setVerify(h === p.fingerprint ? 'ok' : 'mismatch')
  }

  return (
    <div className="space-y-5">
      <PageHeader
        title={m.name}
        back
        subtitle={<span className="flex items-center gap-2 pt-1"><DirectionPill direction={p.direction} /> <span className="text-base">{timeframeLabel(p.timeframe)} · {p.mode === 'pro' ? 'Pro' : 'Simple'}</span></span>}
        right={<StatusBadge status={e.status} />}
      />

      {t && (
        <Link to={`/t/${t.handle}`} className="flex items-center gap-3">
          <Avatar name={t.displayName} color={t.avatarColor} ai={t.kind === 'ai'} size={44} />
          <div className="min-w-0 flex-1">
            <div className="text-lg font-semibold">{t.displayName}</div>
            <div className="text-sm text-muted">Published {formatDateTime(p.publishedAt)} · 🔒 locked</div>
          </div>
        </Link>
      )}

      <MockBadge />

      {/* Current price */}
      <Card className="p-2">
        <div className="px-3 pb-2 pt-2 text-sm font-medium text-muted">{e.status === 'active' ? 'Current price' : 'Final price'}</div>
        <div className="rounded-2xl bg-white px-3.5 py-5">
          <BigPrice price={formatMarketPrice(m, e.currentPrice)} pct={pctOf(e.currentPrice)} />
        </div>
      </Card>

      {/* Price target */}
      <Card className="p-2">
        <div className="px-3 pb-2 pt-2 text-sm font-medium text-muted">Price target</div>
        <div className="rounded-2xl bg-white px-3.5 py-5">
          {locked ? (
            <div className="price-main select-none text-gray-300 blur-[8px]" aria-hidden>{formatMarketPrice(m, p.referencePrice * 1.1)}</div>
          ) : (
            <BigPrice price={formatMarketPrice(m, p.targetPrice)} pct={pctOf(p.targetPrice)} tone={bullish ? 'buy' : 'sell'} />
          )}
        </div>
      </Card>

      {locked ? (
        <Card className="p-6 text-center">
          <div className="text-xl font-bold">🔒 Subscriber-only while active</div>
          <p className="mt-2 text-base text-muted">Target, supports and resistances are revealed to subscribers in real time, and to everyone once the prediction resolves.</p>
          {t && <Link to={`/t/${t.handle}/subscribe`} className="mt-5 block"><Button size="xl">Subscribe to {t.displayName}</Button></Link>}
        </Card>
      ) : (
        <>
          <div className="grid grid-cols-1 gap-4 sm:grid-cols-2">
            <Card className="p-3">
              <div className="px-2 pb-2 pt-1 text-sm font-medium text-muted">Reference price</div>
              <Field><div className="price-secondary">{formatMarketPrice(m, p.referencePrice)}</div></Field>
            </Card>
            <Card className="p-3">
              <div className="px-2 pb-2 pt-1 text-sm font-medium text-muted">{e.status === 'active' ? 'Time remaining' : 'Expired'}</div>
              <Field>
                <div className="price-secondary">{e.status === 'active' ? formatDuration(e.timeRemainingMs) : '0 min'}</div>
              </Field>
            </Card>
            <Card className="p-3">
              <div className="px-2 pb-2 pt-1 text-sm font-medium text-muted">Target progress</div>
              <Field>
                <div className="price-secondary">{formatNumber(Math.round(e.progress * 100))} %</div>
                <div className="mt-3"><ProgressBar value={e.progress} tone={bullish ? 'buy' : 'sell'} /></div>
              </Field>
            </Card>
            <Card className="p-3">
              <div className="px-2 pb-2 pt-1 text-sm font-medium text-muted">Best progress</div>
              <Field>
                <div className="price-secondary">{formatNumber(Math.round(e.maxProgress * 100))} %</div>
                <div className="mt-3"><ProgressBar value={e.maxProgress} tone={bullish ? 'buy' : 'sell'} /></div>
              </Field>
            </Card>
          </div>

          <PriceLadder p={p} e={e} m={m} />

          <div className="grid grid-cols-1 gap-4 sm:grid-cols-2">
            <Outcome label="Target hit before expiry" value={e.targetHit ? 'Yes' : e.status === 'active' ? 'Not yet' : 'No'} detail={e.targetHit ? formatDateTime(e.targetHitAt!) : undefined} good={e.targetHit ? true : e.status === 'active' ? null : false} />
            <Outcome label="Direction at expiry" value={e.directionCorrect == null ? 'Pending' : e.directionCorrect ? 'Correct' : 'Wrong'} detail={e.status === 'active' ? `Expires ${formatDateTime(p.expiresAt)}` : formatDateTime(p.expiresAt)} good={e.directionCorrect} />
          </div>
        </>
      )}

      {/* Collapsible chart, collapsed by default */}
      <Card className="p-3">
        <button type="button" aria-expanded={chartOpen} onClick={() => setChartOpen((o) => !o)} className="flex min-h-[64px] w-full items-center justify-between rounded-2xl bg-white px-5 text-lg font-semibold">
          Price chart
          <span className={cx('text-2xl text-muted transition-transform', chartOpen && 'rotate-180')} aria-hidden>⌄</span>
        </button>
        {chartOpen && (
          <div className="mt-3 rounded-2xl bg-white p-4" data-testid="price-chart">
            <PriceChart series={chartSeries()} lines={lines} color={bullish ? '#059669' : '#dc2626'} markers={[{ t: Date.parse(p.publishedAt), label: 'publish' }]} />
          </div>
        )}
      </Card>

      <Card className="p-3">
        <div className="px-2 pb-2 pt-1 text-sm font-medium text-muted">Proof of publication</div>
        <div className="rounded-2xl bg-white px-5 py-4">
          <p className="text-base">Locked on {formatDateTime(p.publishedAt)}. No retroactive change is possible.</p>
          <div className="mt-3 break-all font-mono text-sm text-muted">SHA-256 {p.fingerprint}</div>
          {verify === 'ok' && <p className="mt-3 text-base font-semibold text-buy">✓ Fingerprint matches the locked payload.</p>}
          {verify === 'mismatch' && <p className="mt-3 text-base font-semibold text-sell">✗ Fingerprint mismatch.</p>}
          {verify === 'mock' && <p className="mt-3 text-base text-muted">Seeded demo predictions carry a simulated fingerprint. Predictions you publish carry a real SHA-256.</p>}
        </div>
      </Card>

      <div className="space-y-3 pb-4">
        <Button size="xl" onClick={runVerify}>Verify fingerprint</Button>
        <Button size="xl" variant="secondary" onClick={() => {
          dispatch({ type: 'report', report: { id: `r-${Date.now()}`, targetType: 'prediction', targetId: p.id, reason: 'Reported by a user from the prediction page', reporter: '@you', createdAt: new Date().toISOString(), status: 'open' } })
          showToast('Thanks. Our team will review this prediction.')
        }}>Report this prediction</Button>
      </div>
    </div>
  )
}

function Outcome({ label, value, detail, good }: { label: string; value: string; detail?: string; good: boolean | null }) {
  return (
    <Card className="p-3">
      <div className="px-2 pb-2 pt-1 text-sm font-medium text-muted">{label}</div>
      <div className="rounded-2xl bg-white px-5 py-4">
        <div className={cx('price-secondary', good == null ? 'text-ink' : good ? 'text-buy' : 'text-sell')}>{value}</div>
        {detail && <div className="mt-1 text-sm text-muted">{detail}</div>}
      </div>
    </Card>
  )
}
