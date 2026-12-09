import {
  CandlestickSeries,
  ColorType,
  CrosshairMode,
  LineSeries,
  LineStyle,
  createChart,
  type IChartApi,
  type IPriceLine,
  type ISeriesApi,
  type MouseEventParams,
  type Time,
  type UTCTimestamp,
  type WhitespaceData,
} from 'lightweight-charts'
import { useEffect, useMemo, useRef, useState } from 'react'
import { INTERVALS, bucketOf, defaultInterval, intervalMs, mergeLevels, spreadLabels, toCandles, type Candle, type IntervalId } from '../lib/candles'
import { formatDateTime, formatMarketPrice, formatNumber, getLocale } from '../lib/format'
import type { LevelStatus } from '../../supabase/functions/_shared/levelEngine'
import type { Market, PricePoint } from '../types'
import { cx } from './ui'

export type ChartLevelKind = 'res' | 'sup' | 'ref' | 'target'
export interface ChartLevel {
  key: string
  price: number
  kind: ChartLevelKind
  touched?: boolean
  /** Technical evaluation of a support/resistance level (levels-v1.0). */
  status?: LevelStatus
  /** Time of the confirmed bounce / rejection, and of the break for broken levels. */
  reactionAt?: number | null
  brokenAt?: number | null
  /** The prediction's target: drawn as a thicker solid line (a level in Pro mode, its own line in Simple mode). */
  isTarget?: boolean
}

const GREEN = '#059669'
const RED = '#dc2626'
const GRAY = '#6b7280'
const colorOf = (k: ChartLevelKind, bullish: boolean) => (k === 'res' ? GREEN : k === 'sup' ? RED : k === 'ref' ? GRAY : bullish ? GREEN : RED)

// Lightweight Charts works in UTC; shift by the local offset so axes read in local time.
const TZ = new Date().getTimezoneOffset() * 60_000
const toTime = (ms: number) => Math.floor((ms - TZ) / 1000) as UTCTimestamp
const fromTime = (t: Time) => (t as number) * 1000 + TZ

interface Overlay {
  publishX: number | null
  expiryX: number | null
  paneW: number
  paneH: number
  axisW: number
  labels: { name: string; y: number; lineY: number; color: string; price: number; touched: boolean; target: boolean; badge: 'ok' | 'ko' | 'neutral' | null }[]
  marks: { x: number; y: number; kind: 'ok' | 'ko'; key: string }[]
}

const badgeOf = (s?: LevelStatus): 'ok' | 'ko' | 'neutral' | null => (s === 'validated' ? 'ok' : s === 'broken' ? 'ko' : s === 'untested' || s === 'unresolved' ? 'neutral' : null)

export function PredictionChart({
  market,
  series,
  livePrice,
  now,
  publishedAt,
  expiresAt,
  direction,
  levels,
}: {
  market: Market
  series: PricePoint[]
  livePrice: number | null
  now: number
  publishedAt: number
  expiresAt: number
  /** null for a locked premium prediction: drawn in neutral colors so the direction is not revealed. */
  direction: 'BUY' | 'SELL' | null
  levels: ChartLevel[]
}) {
  const bullish = direction === 'BUY'
  const horizon = expiresAt - publishedAt
  const [interval, setInterval_] = useState<IntervalId>(() => defaultInterval(horizon))
  const [mode, setMode] = useState<'candles' | 'line'>('candles')
  const [full, setFull] = useState(false)
  const [legend, setLegend] = useState<{ time: number; c: Candle } | null>(null)
  const [overlay, setOverlay] = useState<Overlay>({ publishX: null, expiryX: null, paneW: 0, paneH: 0, axisW: 0, labels: [], marks: [] })

  const box = useRef<HTMLDivElement>(null)
  const chartRef = useRef<IChartApi | null>(null)
  const seriesRef = useRef<ISeriesApi<'Candlestick'> | ISeriesApi<'Line'> | null>(null)
  const linesRef = useRef<IPriceLine[]>([])
  const levelsRef = useRef(levels)
  levelsRef.current = levels

  const ms = intervalMs(interval)
  const isLive = now < expiresAt

  const candles = useMemo(() => {
    const from = Math.max(series[0]?.t ?? 0, Math.min(publishedAt - Math.max(horizon * 0.75, 40 * ms), now - 120 * ms))
    const to = Math.min(now, expiresAt)
    return toCandles(series, ms, from, to, isLive && livePrice != null ? { t: now, p: livePrice } : undefined)
  }, [series, ms, publishedAt, horizon, now, expiresAt, isLive, livePrice])

  // Create the chart once.
  useEffect(() => {
    if (!box.current) return
    const chart = createChart(box.current, {
      autoSize: true,
      layout: { background: { type: ColorType.Solid, color: '#ffffff' }, textColor: GRAY, fontFamily: 'Inter, ui-sans-serif, system-ui, sans-serif', fontSize: 12, attributionLogo: true },
      grid: { vertLines: { visible: false }, horzLines: { color: '#f1f2f4' } },
      rightPriceScale: { borderVisible: false, scaleMargins: { top: 0.08, bottom: 0.08 } },
      timeScale: { borderVisible: false, rightOffset: 16, timeVisible: true, secondsVisible: false },
      crosshair: { mode: CrosshairMode.Magnet, vertLine: { labelBackgroundColor: '#374151' }, horzLine: { labelBackgroundColor: '#374151' } },
      localization: {
        locale: getLocale(),
        priceFormatter: (p: number) => formatNumber(p, market.decimals),
        timeFormatter: (t: Time) => new Intl.DateTimeFormat(getLocale(), { timeZone: 'UTC', dateStyle: 'medium', timeStyle: 'short' }).format(new Date((t as number) * 1000)),
      },
      handleScroll: true,
      handleScale: true,
    })
    chartRef.current = chart
    const onMove = (p: MouseEventParams) => {
      const s = seriesRef.current
      if (!s || !p.time) return setLegend(null)
      const d = p.seriesData.get(s) as { open?: number; high?: number; low?: number; close?: number; value?: number } | undefined
      if (!d) return setLegend(null)
      const v = d.close ?? d.value ?? 0
      setLegend({ time: fromTime(p.time), c: { t: 0, open: d.open ?? v, high: d.high ?? v, low: d.low ?? v, close: v } })
    }
    chart.subscribeCrosshairMove(onMove)
    return () => {
      chart.unsubscribeCrosshairMove(onMove)
      chart.remove()
      chartRef.current = null
      seriesRef.current = null
    }
  }, [market.decimals])

  // (Re)build the series when the interval or the mode changes.
  useEffect(() => {
    const chart = chartRef.current
    if (!chart) return
    if (seriesRef.current) chart.removeSeries(seriesRef.current)
    const autoscaleInfoProvider = (original: () => { priceRange: { minValue: number; maxValue: number } | null; margins?: { above: number; below: number } } | null) => {
      const r = original()
      const prices = levelsRef.current.map((l) => l.price)
      if (!r || !r.priceRange || !prices.length) return r
      return { ...r, priceRange: { minValue: Math.min(r.priceRange.minValue, ...prices), maxValue: Math.max(r.priceRange.maxValue, ...prices) } }
    }
    const common = { priceLineVisible: true, priceLineStyle: LineStyle.Dotted, lastValueVisible: true, autoscaleInfoProvider, priceFormat: { type: 'price' as const, precision: market.decimals, minMove: Math.pow(10, -market.decimals) } }
    seriesRef.current =
      mode === 'candles'
        ? chart.addSeries(CandlestickSeries, { ...common, upColor: GREEN, downColor: RED, borderUpColor: GREEN, borderDownColor: RED, wickUpColor: GREEN, wickDownColor: RED })
        : chart.addSeries(LineSeries, { ...common, color: direction == null ? '#111827' : bullish ? GREEN : RED, lineWidth: 2 })
    linesRef.current = []
  }, [mode, interval, market.decimals, bullish, direction])

  // Data: candles up to now, then empty (whitespace) slots up to the expiry — never invented future prices.
  useEffect(() => {
    const s = seriesRef.current
    const chart = chartRef.current
    if (!s || !chart || !candles.length) return
    const data: ({ time: UTCTimestamp; open: number; high: number; low: number; close: number } | { time: UTCTimestamp; value: number } | WhitespaceData<Time>)[] =
      mode === 'candles'
        ? candles.map((c) => ({ time: toTime(c.t), open: c.open, high: c.high, low: c.low, close: c.close }))
        : candles.map((c) => ({ time: toTime(c.t), value: c.close }))
    if (isLive) {
      const last = candles[candles.length - 1].t
      for (let t = last + ms, n = 0; t <= bucketOf(expiresAt, ms) + Math.max(ms, horizon * 0.06) && n < 500; t += ms, n++) data.push({ time: toTime(t) })
    }
    s.setData(data as never)
  }, [candles, mode, isLive, ms, expiresAt])

  // Fit the visible range to the prediction once per interval/mode.
  useEffect(() => {
    const chart = chartRef.current
    if (!chart || !candles.length) return
    const ts = chart.timeScale()
    const start = Math.max(candles[0].t, publishedAt - Math.max(horizon * 0.5, 20 * ms))
    const end = isLive ? Math.min(bucketOf(expiresAt, ms) + Math.max(ms, horizon * 0.06), candles[candles.length - 1].t + 200 * ms) : candles[candles.length - 1].t
    try {
      ts.setVisibleRange({ from: toTime(start), to: toTime(end) })
    } catch {
      ts.fitContent()
    }
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [interval, mode, full])

  // Prediction price lines (labels are drawn in HTML so they never overlap).
  useEffect(() => {
    const s = seriesRef.current
    if (!s) return
    linesRef.current.forEach((l) => s.removePriceLine(l))
    linesRef.current = levels.map((l) =>
      s.createPriceLine({
        price: l.price,
        color: colorOf(l.kind, bullish),
        lineWidth: l.isTarget ? 3 : 1,
        // Target: thick solid. Pending/touched: dashed. Validated/broken: solid. Untested/unresolved: dotted.
        lineStyle: l.isTarget || l.status === 'validated' || l.status === 'broken' ? LineStyle.Solid : l.status === 'untested' || l.status === 'unresolved' ? LineStyle.Dotted : LineStyle.Dashed,
        axisLabelVisible: false,
        title: '',
      }),
    )
  }, [levels, bullish, mode, interval])

  // Overlay positions (publication / expiry lines, level labels), recomputed each frame.
  useEffect(() => {
    let raf = 0
    let prev = ''
    const tick = () => {
      const chart = chartRef.current
      const s = seriesRef.current
      if (chart && s) {
        const ts = chart.timeScale()
        const pane = chart.paneSize()
        const publishX = ts.timeToCoordinate(toTime(bucketOf(publishedAt, ms)))
        const expiryX = isLive ? ts.timeToCoordinate(toTime(bucketOf(expiresAt, ms))) : null
        const merged = mergeLevels(levelsRef.current.map((l) => ({ key: l.key, price: l.price })))
        const raw = merged.map((m) => s.priceToCoordinate(m.price) ?? -999)
        const ys = spreadLabels(raw, 20, 10, pane.height - 10)
        const labels = merged.map((m, i) => {
          const lv = levelsRef.current.filter((l) => m.keys.includes(l.key))
          const main = lv.find((l) => l.isTarget) ?? lv[0]
          const withStatus = lv.find((l) => l.status)
          return { name: m.name, y: ys[i], lineY: raw[i], color: colorOf(main.kind, bullish), price: m.price, touched: lv.some((l) => l.touched), target: !!main.isTarget, badge: badgeOf(withStatus?.status) }
        })
        const marks: Overlay['marks'] = []
        for (const l of levelsRef.current) {
          const at = l.reactionAt ?? l.brokenAt
          if (at == null) continue
          const x = ts.timeToCoordinate(toTime(bucketOf(at, ms)))
          const y = s.priceToCoordinate(l.price)
          if (x != null && y != null) marks.push({ x, y, kind: l.reactionAt != null ? 'ok' : 'ko', key: l.key })
        }
        const next: Overlay = { publishX, expiryX, paneW: pane.width, paneH: pane.height, axisW: Math.max(0, (box.current?.clientWidth ?? pane.width) - pane.width), labels, marks }
        const key = JSON.stringify(next)
        if (key !== prev) {
          prev = key
          setOverlay(next)
        }
      }
      raf = requestAnimationFrame(tick)
    }
    raf = requestAnimationFrame(tick)
    return () => cancelAnimationFrame(raf)
  }, [publishedAt, expiresAt, ms, isLive, bullish])

  useEffect(() => {
    if (!full) return
    const onKey = (e: KeyboardEvent) => e.key === 'Escape' && setFull(false)
    window.addEventListener('keydown', onKey)
    document.body.style.overflow = 'hidden'
    return () => {
      window.removeEventListener('keydown', onKey)
      document.body.style.overflow = ''
    }
  }, [full])

  const last = candles[candles.length - 1]
  const shown = legend?.c ?? last
  const shownTime = legend?.time ?? (isLive ? now : last?.t)
  const fmt = (v: number) => formatMarketPrice(market, v)

  return (
    <section
      aria-label="Market chart"
      className={cx('bg-white', full ? 'fixed inset-0 z-50 flex flex-col p-3' : 'rounded-3xl bg-card p-2')}
      data-testid="prediction-chart"
    >
      <div className={cx('flex flex-col rounded-2xl bg-white', full && 'flex-1')}>
        <div className="px-3 pt-2 text-sm font-medium text-muted">Chart interval</div>
        <div className="flex items-center gap-2 px-3 pt-1.5">
          <div className="flex gap-1 rounded-xl bg-card p-1" role="radiogroup" aria-label="Chart interval">
            {INTERVALS.map((i) => (
              <button key={i.id} type="button" role="radio" aria-checked={interval === i.id} onClick={() => setInterval_(i.id)} className={cx('h-9 min-w-10 rounded-lg px-2.5 text-sm font-semibold', interval === i.id ? 'bg-white text-ink shadow-sm ring-1 ring-line' : 'text-muted')}>
                {i.id}
              </button>
            ))}
          </div>
          <div className="ml-auto flex gap-1">
            <button type="button" aria-label={mode === 'candles' ? 'Line chart' : 'Candlestick chart'} title={mode === 'candles' ? 'Line chart' : 'Candlestick chart'} onClick={() => setMode(mode === 'candles' ? 'line' : 'candles')} className="flex h-11 w-11 items-center justify-center rounded-xl bg-card">
              {mode === 'candles' ? (
                <svg width="20" height="20" viewBox="0 0 24 24" fill="none" stroke="currentColor" strokeWidth="2" aria-hidden><path d="M3 17l6-6 4 4 8-8" /></svg>
              ) : (
                <svg width="20" height="20" viewBox="0 0 24 24" fill="none" stroke="currentColor" strokeWidth="2" aria-hidden><path d="M7 4v16M17 4v16" /><rect x="5" y="8" width="4" height="7" fill="currentColor" /><rect x="15" y="6" width="4" height="9" /></svg>
              )}
            </button>
            <button type="button" aria-label={full ? 'Exit full screen' : 'Full screen'} onClick={() => setFull(!full)} className="flex h-11 w-11 items-center justify-center rounded-xl bg-card text-lg">
              {full ? '✕' : <svg width="18" height="18" viewBox="0 0 24 24" fill="none" stroke="currentColor" strokeWidth="2.2" aria-hidden><path d="M15 3h6v6M9 21H3v-6M21 3l-7 7M3 21l7-7" /></svg>}
            </button>
          </div>
        </div>

        <div className="flex flex-wrap items-baseline gap-x-3 px-4 pt-2 text-sm text-muted">
          {shown && (
            <>
              <span className="num font-semibold text-ink">{fmt(shown.close)}</span>
              {mode === 'candles' && legend && (
                <span className="num">O {formatNumber(shown.open, market.decimals)} · H {formatNumber(shown.high, market.decimals)} · L {formatNumber(shown.low, market.decimals)}</span>
              )}
              {shownTime != null && <span>{formatDateTime(shownTime)}</span>}
            </>
          )}
        </div>

        <div className={cx('relative mt-1', full ? 'flex-1' : 'h-[340px]')}>
          <div ref={box} className="absolute inset-0" />
          <div className="pointer-events-none absolute inset-0 z-10 overflow-hidden" aria-hidden data-testid="chart-overlay">
            {overlay.publishX != null && overlay.publishX > 0 && (
              <>
                <div className="absolute top-0 bg-white/55" style={{ left: 0, width: overlay.publishX, height: overlay.paneH }} />
                <div className="absolute top-0 border-l border-dashed border-gray-400" style={{ left: overlay.publishX, height: overlay.paneH }} />
                <div className="absolute top-1 -translate-x-1/2 rounded-md bg-ink px-1.5 py-0.5 text-[11px] font-semibold text-white" style={{ left: overlay.publishX }}>Published</div>
              </>
            )}
            {overlay.expiryX != null && overlay.expiryX < overlay.paneW && (
              <>
                <div className="absolute top-0 border-l border-dotted border-gray-400" style={{ left: overlay.expiryX, height: overlay.paneH }} />
                <div className="absolute bottom-1 -translate-x-1/2 rounded-md bg-card px-1.5 py-0.5 text-[11px] font-semibold text-ink" style={{ left: overlay.expiryX }}>Expiry</div>
              </>
            )}
            {overlay.marks.map((mk) =>
              mk.x < 0 || mk.x > overlay.paneW ? null : (
                <div key={mk.key} className={cx('absolute flex h-5 w-5 -translate-x-1/2 -translate-y-1/2 items-center justify-center rounded-full text-[11px] font-bold text-white ring-2 ring-white', mk.kind === 'ok' ? 'bg-buy' : 'bg-sell')} style={{ left: mk.x, top: mk.y }}>
                  {mk.kind === 'ok' ? '✓' : '✕'}
                </div>
              ),
            )}
            {overlay.labels.map((l) =>
              l.lineY < -100 ? null : (
                <div key={l.name} className={cx('absolute flex -translate-y-1/2 items-center gap-1.5 whitespace-nowrap rounded-md px-1.5 text-[12px] font-bold', l.target ? 'py-0.5 text-white' : 'bg-white/90')} style={{ top: l.y, right: overlay.axisW + 4, color: l.target ? '#fff' : l.color, background: l.target ? l.color : undefined, maxWidth: overlay.paneW - 8 }}>
                  {l.badge && (
                    <span data-testid={`badge-${l.badge}`} className={cx('flex h-4 w-4 items-center justify-center rounded-full text-[10px] leading-none text-white', l.badge === 'ok' ? 'bg-buy' : l.badge === 'ko' ? 'bg-sell' : 'bg-gray-400')}>
                      {l.badge === 'ok' ? '✓' : l.badge === 'ko' ? '✕' : '○'}
                    </span>
                  )}
                  <span>{l.name}{!l.badge && l.touched ? ' ✓' : ''}</span>
                  <span className="num font-semibold">{l.target ? '— ' : ''}{formatNumber(l.price, market.decimals)}</span>
                </div>
              ),
            )}
          </div>
        </div>
        <div className="px-4 pb-3 pt-1 text-xs text-muted">
          Shaded area: market before publication. ✓ confirmed reaction · ✕ broken level · ○ untested. Pinch or scroll to zoom, drag to pan.
        </div>
      </div>
    </section>
  )
}
