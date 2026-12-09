import { useMemo, useState } from 'react'
import { Link, useNavigate, useSearchParams } from 'react-router-dom'
import type { LevelKey, Levels } from '../../supabase/functions/_shared/validation'
import { LEVEL_KEYS, RESISTANCE_KEYS, SUPPORT_KEYS, validatePrediction } from '../../supabase/functions/_shared/validation'
import { LevelLadder, TargetPicker } from '../components/LevelLadder'
import { MarketRow } from '../components/MarketRow'
import { useScrollTopOn } from '../components/ScrollToTop'
import { NumberField, Slider } from '../components/NumberField'
import { BigPrice, Button, Card, Chip, DirectionPill, MockBadge, Segmented, cx } from '../components/ui'
import { ASSET_CLASSES, MARKETS, getMarket } from '../data/markets'
import { getLiveChange, getLivePrice } from '../data/prices'
import { formatDateTime, formatMarketPrice, formatPct, roundTo, stepFor } from '../lib/format'
import { AMPLITUDES, clampTarget, defaultLevels, defaultTarget, normalizeLevels, sliderRange } from '../lib/levels'
import { TIMEFRAMES } from '../lib/timeframes'
import { useApp, useLiveTick } from '../store/AppStore'
import type { AssetClass, Direction, Prediction, PredictionMode, TimeframeId } from '../types'

type StepId = 'market' | 'direction' | 'levels' | 'target' | 'timeframe' | 'review'
const SIMPLE_FLOW: StepId[] = ['market', 'direction', 'levels', 'timeframe', 'review']
const PRO_FLOW: StepId[] = ['market', 'direction', 'levels', 'target', 'timeframe', 'review']
const LABELS: Record<StepId, string> = { market: 'Select market', direction: 'BUY or SELL', levels: 'Price levels', target: 'Target level', timeframe: 'Timeframe', review: 'Review & Publish' }
const questionOf = (id: StepId, mode: PredictionMode) =>
  ({ market: 'Which market?', direction: 'Up or down?', levels: mode === 'pro' ? 'Set your supports & resistances' : 'Where will the price go?', target: 'Which level is your target?', timeframe: 'By when?', review: 'Review & publish' })[id]

function toLocalInput(ms: number) {
  const d = new Date(ms - new Date(ms).getTimezoneOffset() * 60000)
  return d.toISOString().slice(0, 16)
}

export default function CreatePrediction() {
  useLiveTick()
  const [params] = useSearchParams()
  const navigate = useNavigate()
  const { publish, state } = useApp()
  const canPremium = state.settings.premiumEnabled && state.settings.monthlyPrice != null
  const preset = params.get('market')
  const [step, setStep] = useState<StepId>(preset ? 'direction' : 'market')
  const [symbol, setSymbol] = useState<string | null>(preset && MARKETS.some((m) => m.symbol === preset) ? preset : null)
  const [filter, setFilter] = useState<AssetClass | 'all'>('all')
  const [query, setQuery] = useState('')
  const [direction, setDirection] = useState<Direction | null>(null)
  const [reference, setReference] = useState<number | null>(null)
  const [mode, setMode] = useState<PredictionMode>('simple')
  const [amplitude, setAmplitude] = useState<number>(0.1)
  const [customAmp, setCustomAmp] = useState<number | null>(null)
  const [target, setTarget] = useState<number>(0)
  const [levels, setLevelsRaw] = useState<Levels>({})
  const [targetLevel, setTargetLevel] = useState<LevelKey | null>(null)
  const [timeframe, setTimeframe] = useState<TimeframeId | null>(null)
  const [customDate, setCustomDate] = useState<string>(() => toLocalInput(Date.now() + 3 * 86400000))
  const [errors, setErrors] = useState<string[]>([])
  const [publishing, setPublishing] = useState(false)
  const [published, setPublished] = useState<Prediction | null>(null)
  const [visibility, setVisibility] = useState<'public' | 'premium'>('public')

  const market = symbol ? getMarket(symbol) : null
  const amp = customAmp ?? amplitude
  const flow = mode === 'pro' ? PRO_FLOW : SIMPLE_FLOW
  const stepIndex = flow.indexOf(step)
  useScrollTopOn(`${step}:${published?.id ?? ''}`)
  const next = () => setStep(flow[stepIndex + 1])
  // A level that is switched off can no longer be the target.
  const setLevels = (l: Levels) => {
    setLevelsRaw(l)
    if (targetLevel && l[targetLevel] == null) setTargetLevel(null)
  }
  // Pro: the target IS the selected level and follows its value until publication.
  const effectiveTarget = mode === 'pro' ? (targetLevel ? (levels[targetLevel] ?? null) : null) : target

  const expiresAt = useMemo(() => {
    if (!timeframe) return null
    if (timeframe === 'custom') {
      const t = Date.parse(customDate)
      return Number.isNaN(t) ? null : new Date(t).toISOString()
    }
    const ms = TIMEFRAMES.find((t) => t.id === timeframe)!.ms as number
    return new Date(Date.now() + ms).toISOString()
  }, [timeframe, customDate])

  const chooseMarket = (s: string) => {
    setSymbol(s)
    setDirection(null)
    setLevels({})
    setTargetLevel(null)
    setStep('direction')
  }

  const chooseDirection = (d: Direction) => {
    if (!market) return
    // The reference price is captured when the direction is chosen (server re-captures it at publish in production).
    const ref = roundTo(getLivePrice(market.symbol), market.decimals)
    setReference(ref)
    setDirection(d)
    setTarget(defaultTarget(ref, d, amp, market.decimals))
    setLevelsRaw(mode === 'pro' ? defaultLevels(ref, amp, market.decimals) : {})
    setTargetLevel(null)
    setStep('levels')
  }

  const changeAmplitude = (a: number, custom = false) => {
    if (custom) setCustomAmp(a)
    else {
      setCustomAmp(null)
      setAmplitude(a)
    }
    if (market && reference && direction) {
      const r = sliderRange('target', reference, a, market.decimals, direction)
      setTarget((t) => clampTarget(Math.min(Math.max(t, r.min), r.max), reference, direction, market.decimals))
    }
  }

  const changeMode = (m: PredictionMode) => {
    setMode(m)
    if (m === 'pro' && market && reference && !LEVEL_KEYS.some((k) => levels[k] != null)) setLevelsRaw(defaultLevels(reference, amp, market.decimals))
  }

  const draftLevels: Levels = mode === 'pro' ? levels : {}

  const doPublish = async () => {
    if (!market || !direction || !reference || !timeframe || !expiresAt) return
    setPublishing(true)
    setErrors([])
    const res = await publish({ marketSymbol: market.symbol, direction, mode, referencePrice: reference, targetPrice: effectiveTarget ?? NaN, levels: draftLevels, targetLevel: mode === 'pro' ? targetLevel : null, expiresAt, timeframe, premium: visibility === 'premium' && canPremium })
    setPublishing(false)
    if (res.ok) setPublished(res.prediction)
    else setErrors(res.errors)
  }

  if (published && market) {
    return (
      <div className="mx-auto max-w-xl px-4 py-10 text-center pa-pop">
        <div className="mx-auto flex h-20 w-20 items-center justify-center rounded-full bg-buy-soft text-4xl">🔒</div>
        <h1 className="mt-6 text-3xl font-bold tracking-tight">Prediction published</h1>
        <p className="mt-2 text-muted">Locked and timestamped on {formatDateTime(published.publishedAt)}. It can no longer be edited.</p>
        <Card className="mt-6 p-4 text-left">
          <div className="flex items-center gap-2">
            <span className="text-lg font-bold">{market.name}</span>
            <DirectionPill direction={published.direction} />
          </div>
          {published.targetLevel && <div className="mt-3 text-base font-semibold text-muted">Target · {published.targetLevel.toUpperCase()}</div>}
          <div className="price-main mt-2 rounded-2xl bg-white px-5 py-4">{formatMarketPrice(market, published.targetPrice)}</div>
          <div className="mt-3 break-all rounded-2xl bg-white p-4 font-mono text-sm text-muted">SHA-256 {published.fingerprint}</div>
        </Card>
        <div className="mt-6 space-y-3">
          <Button size="xl" onClick={() => navigate(`/p/${published.id}`)}>Track this prediction</Button>
          <Button size="xl" variant="secondary" onClick={() => navigate('/')}>Back to Home</Button>
        </div>
      </div>
    )
  }

  const back = () => (stepIndex <= 0 ? navigate(-1) : setStep(flow[stepIndex - 1]))
  const targetPct = reference ? (target - reference) / reference : 0
  const effPct = reference && effectiveTarget != null ? (effectiveTarget - reference) / reference : 0
  const range = market && reference && direction ? sliderRange('target', reference, amp, market.decimals, direction) : null

  return (
    <div className="mx-auto flex min-h-screen max-w-xl flex-col px-4 pb-8">
      <header className="sticky top-0 z-20 -mx-4 bg-white/90 px-4 pb-3 pt-4 backdrop-blur">
        <div className="flex items-center gap-3">
          <button type="button" onClick={back} aria-label="Back" className="flex h-11 w-11 items-center justify-center rounded-full bg-card text-xl">‹</button>
          <div className="flex-1">
            <div className="text-sm font-semibold uppercase tracking-wide text-muted">Step {stepIndex + 1} of {flow.length} · {LABELS[step]}</div>
            <div className="mt-2 flex gap-1.5" aria-hidden>
              {flow.map((_, i) => (
                <span key={i} className={cx('h-1.5 flex-1 rounded-full', i <= stepIndex ? 'bg-ink' : 'bg-gray-200')} />
              ))}
            </div>
          </div>
          <Link to="/" aria-label="Close" className="flex h-11 w-11 items-center justify-center rounded-full bg-card text-lg">✕</Link>
        </div>
      </header>

      <h1 className="mb-6 mt-4 text-3xl font-bold tracking-tight">{questionOf(step, mode)}</h1>

      {step === 'market' && (
        <section className="space-y-3">
          <input aria-label="Search markets" placeholder="Search Bitcoin, Gold, Apple…" value={query} onChange={(e) => setQuery(e.target.value)} className="h-16 w-full rounded-2xl border-2 border-card bg-card px-5 text-lg outline-none focus:border-ink focus:bg-white" />
          <div className="-mx-4 flex gap-2 overflow-x-auto px-4 pb-1">
            <Chip active={filter === 'all'} onClick={() => setFilter('all')}>All</Chip>
            {ASSET_CLASSES.map((a) => (
              <Chip key={a.id} active={filter === a.id} onClick={() => setFilter(a.id)}>{a.label}</Chip>
            ))}
          </div>
          <div className="space-y-2">
            {MARKETS.filter((m) => (filter === 'all' || m.assetClass === filter) && (m.name + m.symbol).toLowerCase().includes(query.toLowerCase())).map((m) => (
              <MarketRow key={m.symbol} market={m} selected={symbol === m.symbol} onClick={() => chooseMarket(m.symbol)} />
            ))}
          </div>
        </section>
      )}

      {step === 'direction' && market && (
        <section className="flex flex-col">
          <Card className="p-3">
            <div className="flex items-center justify-between px-2 pb-2 pt-1">
              <div className="text-sm font-medium text-muted">{market.name} · current price</div>
              <MockBadge />
            </div>
            <div className="rounded-2xl bg-white px-5 py-5">
              <BigPrice price={formatMarketPrice(market, getLivePrice(market.symbol))} pct={getLiveChange(market.symbol)} />
            </div>
          </Card>
          <div className="mt-8 grid grid-cols-1 gap-4">
            <button type="button" onClick={() => chooseDirection('BUY')} className={cx('min-h-[150px] rounded-3xl bg-buy text-white transition-transform active:scale-[0.99]', direction === 'BUY' && 'ring-4 ring-emerald-200')}>
              <div className="text-4xl font-black tracking-tight">▲ BUY</div>
              <div className="mt-1 text-base font-medium opacity-90">I expect the price to rise</div>
            </button>
            <button type="button" onClick={() => chooseDirection('SELL')} className={cx('min-h-[150px] rounded-3xl bg-sell text-white transition-transform active:scale-[0.99]', direction === 'SELL' && 'ring-4 ring-red-200')}>
              <div className="text-4xl font-black tracking-tight">▼ SELL</div>
              <div className="mt-1 text-base font-medium opacity-90">I expect the price to fall</div>
            </button>
          </div>
          <p className="mt-5 text-center text-sm text-muted">A prediction is not a trade. No money is placed on any asset.</p>
        </section>
      )}

      {step === 'levels' && market && reference && direction && range && (
        <section className="space-y-6">
          <Segmented label="Mode" value={mode} onChange={changeMode} options={[{ id: 'simple', label: 'Simple' }, { id: 'pro', label: 'Pro' }]} />
          <Card className="p-3">
            <div className="flex items-center justify-between rounded-2xl bg-white px-4 py-4">
              <span className="text-base font-medium text-muted">Reference price</span>
              <span className="num text-xl font-bold">{formatMarketPrice(market, reference)}</span>
            </div>
            {mode === 'simple' && (<>
            <div className="mt-5 px-1 text-sm font-medium text-muted">Target price</div>
            <div className="mt-2">
              <NumberField
                label="Target price"
                tone={direction === 'BUY' ? 'buy' : 'sell'}
                value={target}
                decimals={market.decimals}
                onCommit={(n) => setTarget(clampTarget(n, reference, direction, market.decimals))}
                suffix={<span className={cx('num shrink-0 text-[15px] font-semibold', targetPct >= 0 ? 'text-buy' : 'text-sell')} data-testid="target-pct">{formatPct(targetPct)}</span>}
              />
            </div>
            <Slider label="Target slider" value={target} min={range.min} max={range.max} step={stepFor(market.decimals)} color={direction === 'BUY' ? '#059669' : '#dc2626'} onChange={(n) => setTarget(clampTarget(n, reference, direction, market.decimals))} />
            </>)}
            <div className="mt-4 px-1 text-sm font-medium text-muted">Amplitude</div>
            <div className="mt-2 flex flex-wrap gap-2">
              {AMPLITUDES.map((a) => (
                <Chip onCard key={a} active={customAmp == null && amplitude === a} onClick={() => changeAmplitude(a)}>{Math.round(a * 100)} %</Chip>
              ))}
              <Chip onCard active={customAmp != null} onClick={() => changeAmplitude(customAmp ?? 0.3, true)}>Custom</Chip>
            </div>
            {customAmp != null && (
              <div className="mt-3 flex items-center gap-3">
                <input aria-label="Custom amplitude in percent" type="number" min={1} max={500} value={Math.round(customAmp * 100)} onChange={(e) => changeAmplitude(Math.max(0.01, Math.min(5, Number(e.target.value) / 100)), true)} className="num h-14 w-32 rounded-xl bg-white px-4 text-xl font-bold" />
                <span className="text-base text-muted">% max range</span>
              </div>
            )}
          </Card>
          {mode === 'pro' && (
            <div>
              <div className="mb-3 text-base font-semibold text-muted">Supports & resistances</div>
              <LevelLadder market={market} reference={reference} amplitude={amp} levels={levels} onChange={(l) => setLevels(normalizeLevels(l, reference, market.decimals))} />
            </div>
          )}
          <Button size="xl" disabled={mode === 'pro' && !(direction === 'BUY' ? RESISTANCE_KEYS : SUPPORT_KEYS).some((k) => levels[k] != null)} onClick={next}>Continue</Button>
          {mode === 'pro' && !(direction === 'BUY' ? RESISTANCE_KEYS : SUPPORT_KEYS).some((k) => levels[k] != null) && (
            <p className="text-center text-base text-sell">Enable at least one {direction === 'BUY' ? 'resistance' : 'support'}: your target will be one of them.</p>
          )}
        </section>
      )}

      {step === 'target' && market && reference && direction && (
        <section className="space-y-4">
          <p className="text-base text-muted">Tap the {direction === 'BUY' ? 'resistance' : 'support'} you expect the price to reach. It becomes your price target.</p>
          <TargetPicker market={market} reference={reference} direction={direction} levels={levels} selected={targetLevel} onSelect={setTargetLevel} />
          <Button size="xl" disabled={!targetLevel} onClick={next}>Continue</Button>
        </section>
      )}

      {step === 'timeframe' && (
        <section className="space-y-4">
          <div className="grid grid-cols-2 gap-3">
            {TIMEFRAMES.map((t) => (
              <button key={t.id} type="button" onClick={() => setTimeframe(t.id)} aria-pressed={timeframe === t.id} className={cx('min-h-[76px] rounded-3xl border text-lg font-bold transition-colors', timeframe === t.id ? 'border-ink bg-ink text-white' : 'border-card bg-card hover:bg-gray-200', t.id === 'custom' && 'col-span-2')}>
                {t.label}
              </button>
            ))}
          </div>
          {timeframe === 'custom' && (
            <Card className="p-4">
              <label className="text-sm font-semibold text-muted" htmlFor="custom-date">Expiry date & time</label>
              <input id="custom-date" type="datetime-local" value={customDate} min={toLocalInput(Date.now() + 3600000)} max={toLocalInput(Date.now() + 365 * 86400000)} onChange={(e) => setCustomDate(e.target.value)} className="mt-3 h-16 w-full rounded-2xl bg-white px-5 text-lg" />
            </Card>
          )}
          {expiresAt && <div className="text-center text-base text-muted">Expires {formatDateTime(expiresAt)}</div>}
          <Button size="xl" disabled={!expiresAt} onClick={next}>Continue</Button>
        </section>
      )}

      {step === 'review' && market && direction && reference && expiresAt && timeframe && (
        <section className="space-y-4">
          <Card className="p-3"><div className="divide-y-2 divide-card rounded-2xl bg-white">
            <Row label="Market" value={<span className="font-bold">{market.name}</span>} />
            <Row label="Direction" value={<DirectionPill direction={direction} className="text-sm" />} />
            <Row label="Reference price" value={formatMarketPrice(market, reference)} />
            <Row label={mode === 'pro' && targetLevel ? `Target · ${targetLevel.toUpperCase()}` : 'Target price'} value={effectiveTarget != null ? <span>{formatMarketPrice(market, effectiveTarget)} <span className={cx('text-base', effPct >= 0 ? 'text-buy' : 'text-sell')}>{formatPct(effPct)}</span></span> : '—'} big />
            <Row label="Mode" value={mode === 'pro' ? 'Pro' : 'Simple'} />
            {mode === 'pro' &&
              (['r3', 'r2', 'r1', 's1', 's2', 's3'] as LevelKey[]).filter((k) => levels[k] != null).map((k) => (
                <Row key={k} label={k === targetLevel ? `${k.toUpperCase()} · TARGET ✓` : k.toUpperCase()} value={<span>{formatMarketPrice(market, levels[k] as number)} <span className="text-muted">{formatPct(((levels[k] as number) - reference) / reference)}</span></span>} />
              ))}
            <Row label="Timeframe" value={TIMEFRAMES.find((t) => t.id === timeframe)!.label} />
            <Row label="Expires" value={formatDateTime(expiresAt)} />
          </div></Card>
          <fieldset className="rounded-3xl bg-card p-3" data-testid="visibility">
            <legend className="px-2 pb-2 text-sm font-medium text-muted">Visibility</legend>
            <div className="grid grid-cols-2 gap-2" role="radiogroup" aria-label="Visibility">
              {(['public', 'premium'] as const).map((v) => {
                const disabled = v === 'premium' && !canPremium
                return (
                  <button key={v} type="button" role="radio" aria-checked={visibility === v} disabled={disabled} onClick={() => setVisibility(v)}
                    className={cx('min-h-[64px] rounded-2xl px-4 py-2 text-left', visibility === v ? 'bg-ink text-white' : 'bg-white', disabled && 'opacity-50')}>
                    <span className="block text-base font-semibold">{v === 'public' ? 'Public' : '🔒 Premium'}</span>
                    <span className={cx('block text-sm', visibility === v ? 'text-white/80' : 'text-muted')}>{v === 'public' ? 'Visible to everyone' : 'Paid subscribers only'}</span>
                  </button>
                )
              })}
            </div>
            {!canPremium && <p className="px-2 pt-2 text-sm text-muted">Premium predictions need premium subscriptions enabled. <Link to="/monetization" className="font-semibold text-buy">Set up monetization</Link></p>}
            <p className="px-2 pt-2 text-sm text-muted">Public and premium predictions count the same in your verified statistics. Premium predictions become public once resolved.</p>
          </fieldset>
          <div className="rounded-3xl bg-amber-50 p-5 text-base text-amber-800">
            🔒 Once published, this prediction is <b>locked and timestamped</b>. It cannot be edited or deleted, and it stays in your public history whatever the outcome.
          </div>
          {(() => {
            const v = validatePrediction({ marketSymbol: market.symbol, direction, mode, referencePrice: reference, targetPrice: effectiveTarget ?? NaN, levels: draftLevels, targetLevel: mode === 'pro' ? targetLevel : null, expiresAt })
            const all = [...errors, ...(v.ok ? [] : v.errors.map((e) => e.message))]
            return all.length ? (
              <ul role="alert" className="space-y-1 rounded-3xl bg-sell-soft p-5 text-base font-medium text-sell">
                {[...new Set(all)].map((e) => <li key={e}>• {e}</li>)}
              </ul>
            ) : null
          })()}
          <Button size="xl" variant={direction === 'BUY' ? 'buy' : 'sell'} disabled={publishing || (mode === 'pro' && !targetLevel)} onClick={doPublish}>
            {publishing ? 'Publishing…' : 'Publish Prediction'}
          </Button>
        </section>
      )}
    </div>
  )
}

function Row({ label, value, big }: { label: string; value: React.ReactNode; big?: boolean }) {
  return (
    <div className="flex items-center justify-between gap-4 px-5 py-4">
      <span className="text-base text-muted">{label}</span>
      <span className={cx('num text-right text-lg font-semibold', big && 'price-secondary')}>{value}</span>
    </div>
  )
}
