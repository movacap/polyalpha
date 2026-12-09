import { useState } from 'react'
import { Link, useParams } from 'react-router-dom'
import { LEVEL_KEYS, canonicalPayload } from '../../supabase/functions/_shared/validation'
import { PriceChart, type ChartLine } from '../components/Charts'
import { Avatar, BigPrice, Button, Card, DirectionPill, Empty, MockBadge, PageHeader, ProgressBar, StatusBadge, cx } from '../components/ui'
import { getMarket } from '../data/markets'
import { HOUR, getLivePrice, getSeries } from '../data/prices'
import { CURRENT_USER_ID, getTrader } from '../data/traders'
import { evaluate } from '../lib/evaluations'
import { formatDateTime, formatDuration, formatMarketPrice, formatPct } from '../lib/format'
import { timeframeLabel } from '../lib/timeframes'
import { lowerBound } from '../lib/tracking'
import { sha256Hex, useApp, useLiveTick } from '../store/AppStore'

export default function PredictionDetail() {
  useLiveTick()
  const { id } = useParams()
  const { allPredictions, state, dispatch, showToast } = useApp()
  const [verify, setVerify] = useState<'idle' | 'ok' | 'mismatch' | 'mock'>('idle')
  const p = allPredictions.find((x) => x.id === id)
  if (!p) return <div className="pt-6"><PageHeader title="Prediction" back="/" /><Empty title="Prediction not found" /></div>
  const m = getMarket(p.marketSymbol)
  const t = getTrader(p.authorId)
  const e = evaluate(p)
  const subscribed = state.subscriptions.includes(p.authorId) || p.authorId === CURRENT_USER_ID
  const locked = p.premium && e.status === 'active' && !subscribed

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
  const lines: ChartLine[] = locked
    ? [{ value: p.referencePrice, label: 'Ref', color: '#6b7280', dashed: true }]
    : [
        { value: p.targetPrice, label: 'Target', color: p.direction === 'BUY' ? '#059669' : '#dc2626' },
        { value: p.referencePrice, label: 'Ref', color: '#6b7280', dashed: true },
        ...LEVEL_KEYS.filter((k) => p.levels[k] != null).map((k) => ({ value: p.levels[k] as number, label: k.toUpperCase(), color: k.startsWith('r') ? '#f87171' : '#34d399', dashed: true })),
      ]

  const runVerify = async () => {
    if (p.authorId !== CURRENT_USER_ID) return setVerify('mock')
    const h = await sha256Hex(canonicalPayload({ ...p, authorId: p.authorId }))
    setVerify(h === p.fingerprint ? 'ok' : 'mismatch')
  }

  return (
    <div>
      <PageHeader title={m.name} back subtitle={<span className="flex items-center gap-2"><DirectionPill direction={p.direction} /> {timeframeLabel(p.timeframe)} · {p.mode === 'pro' ? 'Pro' : 'Simple'}</span>} right={<StatusBadge status={e.status} />} />
      {t && (
        <Link to={`/t/${t.handle}`} className="mb-4 flex items-center gap-3">
          <Avatar name={t.displayName} color={t.avatarColor} ai={t.kind === 'ai'} size={36} />
          <div>
            <div className="font-semibold">{t.displayName}</div>
            <div className="text-xs text-muted">Published {formatDateTime(p.publishedAt)}</div>
          </div>
        </Link>
      )}

      <Card className="p-5">
        <div className="flex items-center justify-between text-sm text-muted">
          <span>{e.status === 'active' ? 'Current price' : 'Final price'}</span>
          <MockBadge />
        </div>
        <div className="mt-1">
          <BigPrice price={formatMarketPrice(m, e.currentPrice)} pct={(e.currentPrice - p.referencePrice) / p.referencePrice} />
        </div>
        <div className="mt-4">
          <PriceChart series={series} lines={lines} color={p.direction === 'BUY' ? '#059669' : '#dc2626'} markers={[{ t: start, label: 'publish' }]} />
        </div>
      </Card>

      <Card className="mt-4 p-5">
        {locked ? (
          <div className="text-center">
            <div className="text-lg font-bold">🔒 Subscriber-only while active</div>
            <p className="mt-1 text-sm text-muted">Target, supports and resistances are revealed to subscribers in real time, and to everyone once the prediction resolves.</p>
            {t && <Link to={`/t/${t.handle}/subscribe`}><Button size="xl" className="mt-4">Subscribe to {t.displayName}</Button></Link>}
          </div>
        ) : (
          <>
            <div className="grid grid-cols-2 gap-4">
              <Metric label="Reference" value={formatMarketPrice(m, p.referencePrice)} />
              <Metric label="Target" value={formatMarketPrice(m, p.targetPrice)} sub={formatPct((p.targetPrice - p.referencePrice) / p.referencePrice)} tone={p.direction === 'BUY' ? 'buy' : 'sell'} />
              <Metric label={e.status === 'active' ? 'Time left' : 'Expired'} value={e.status === 'active' ? formatDuration(e.timeRemainingMs) : formatDateTime(p.expiresAt)} />
              <Metric label="Best progress" value={`${Math.round(e.maxProgress * 100)} %`} />
            </div>
            <div className="mt-5">
              <div className="mb-1.5 flex justify-between text-sm"><span className="font-semibold">Progress to target</span><span className="num font-semibold">{Math.round(e.progress * 100)} %</span></div>
              <ProgressBar value={e.progress} tone={p.direction === 'BUY' ? 'buy' : 'sell'} />
            </div>
            <div className="mt-5 grid grid-cols-2 gap-3 text-sm">
              <Outcome label="Target hit before expiry" value={e.targetHit ? `Yes · ${formatDateTime(e.targetHitAt!)}` : e.status === 'active' ? 'Not yet' : 'No'} good={e.targetHit} />
              <Outcome label="Direction at expiry" value={e.directionCorrect == null ? 'Pending' : e.directionCorrect ? 'Correct' : 'Wrong'} good={e.directionCorrect} />
            </div>
            {e.levels.length > 0 && (
              <div className="mt-5">
                <div className="mb-2 text-sm font-semibold">Supports & resistances</div>
                <div className="divide-y divide-line rounded-2xl border border-line">
                  {e.levels.map((l) => (
                    <div key={l.key} className="flex items-center justify-between px-3 py-2.5 text-sm">
                      <span className={cx('font-bold', l.key.startsWith('r') ? 'text-sell' : 'text-buy')}>{l.key.toUpperCase()}</span>
                      <span className="num font-semibold">{formatMarketPrice(m, l.value)}</span>
                      <span className={cx('text-xs font-semibold', l.touched ? 'text-ink' : 'text-muted')}>{l.touched ? `Touched ${formatDateTime(l.touchedAt!)}` : 'Not touched'}</span>
                    </div>
                  ))}
                </div>
              </div>
            )}
          </>
        )}
      </Card>

      <Card className="mt-4 p-5">
        <div className="text-sm font-semibold">Proof of publication</div>
        <p className="mt-1 text-xs text-muted">Locked at {formatDateTime(p.publishedAt)}. No retroactive change is possible: the fingerprint below is the SHA-256 of the canonical prediction payload.</p>
        <div className="mt-3 break-all rounded-xl bg-canvas p-3 font-mono text-[11px]">{p.fingerprint}</div>
        <div className="mt-3 flex flex-wrap gap-2">
          <Button size="sm" variant="secondary" onClick={runVerify}>Verify fingerprint</Button>
          <Button size="sm" variant="ghost" onClick={() => {
            dispatch({ type: 'report', report: { id: `r-${Date.now()}`, targetType: 'prediction', targetId: p.id, reason: 'Reported by a user from the prediction page', reporter: '@you', createdAt: new Date().toISOString(), status: 'open' } })
            showToast('Thanks. Our team will review this prediction.')
          }}>Report</Button>
        </div>
        {verify === 'ok' && <p className="mt-2 text-sm font-semibold text-buy">✓ Fingerprint matches the locked payload.</p>}
        {verify === 'mismatch' && <p className="mt-2 text-sm font-semibold text-sell">✗ Fingerprint mismatch.</p>}
        {verify === 'mock' && <p className="mt-2 text-sm text-muted">Seeded demo predictions carry a simulated fingerprint. Predictions you publish carry a real SHA-256.</p>}
      </Card>
    </div>
  )
}

function Metric({ label, value, sub, tone }: { label: string; value: string; sub?: string; tone?: 'buy' | 'sell' }) {
  return (
    <div>
      <div className="text-xs text-muted">{label}</div>
      <div className="num text-xl font-bold">{value} {sub && <span className={cx('text-sm', tone === 'buy' ? 'text-buy' : 'text-sell')}>{sub}</span>}</div>
    </div>
  )
}

function Outcome({ label, value, good }: { label: string; value: string; good: boolean | null }) {
  return (
    <div className={cx('rounded-2xl p-3', good == null ? 'bg-canvas' : good ? 'bg-buy-soft' : 'bg-sell-soft')}>
      <div className="text-xs text-muted">{label}</div>
      <div className={cx('mt-0.5 font-bold', good == null ? '' : good ? 'text-buy' : 'text-sell')}>{value}</div>
    </div>
  )
}
