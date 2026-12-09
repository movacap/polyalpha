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
} from 'lightweight-charts'
import { useEffect, useMemo, useRef, useState } from 'react'
import { INTERVALS, bucketOf, intervalMs, spreadLabels, toCandles, type Candle, type IntervalId } from '../lib/candles'
import { formatDateTime, formatMarketPrice, formatNumber, getLocale } from '../lib/format'
import type { Market, PricePoint } from '../types'
import { cx } from './ui'

export interface ConsensusLine {
  key: string
  label: string
  price: number
  color: string
  style: 'solid' | 'dashed' | 'dotted'
  width?: number
}

const TZ = new Date().getTimezoneOffset() * 60_000
const toTime = (ms: number) => Math.floor((ms - TZ) / 1000) as UTCTimestamp
const fromTime = (t: Time) => (t as number) * 1000 + TZ

/**
 * Market candles (actual prices only) with forward-looking consensus overlays:
 * consensus target, 25–75 % target range (shaded), consensus levels and the
 * history of the consensus target. Nothing is drawn as a future price path.
 */
export function ConsensusChart({
  market,
  series,
  livePrice,
  now,
  horizonMs,
  lines,
  range,
  targetHistory,
}: {
  market: Market
  series: PricePoint[]
  livePrice: number
  now: number
  horizonMs: number
  lines: ConsensusLine[]
  range: { low: number; high: number } | null
  targetHistory: { t: number; price: number }[]
}) {
  const [interval, setInterval_] = useState<IntervalId>(() => (horizonMs <= 4 * 3600_000 ? '1H' : horizonMs <= 7 * 86_400_000 ? '4H' : horizonMs <= 90 * 86_400_000 ? '1D' : '1W'))
  const [full, setFull] = useState(false)
  const [legend, setLegend] = useState<{ time: number; c: Candle } | null>(null)
  const [overlay, setOverlay] = useState<{ nowX: number | null; paneW: number; paneH: number; axisW: number; band: [number, number] | null; labels: { key: string; text: string; y: number; color: string }[] }>({ nowX: null, paneW: 0, paneH: 0, axisW: 0, band: null, labels: [] })
  const box = useRef<HTMLDivElement>(null)
  const chartRef = useRef<IChartApi | null>(null)
  const seriesRef = useRef<ISeriesApi<'Candlestick'> | null>(null)
  const histRef = useRef<ISeriesApi<'Line'> | null>(null)
  const priceLines = useRef<IPriceLine[]>([])
  const linesRef = useRef(lines)
  const rangeRef = useRef(range)
  useEffect(() => {
    linesRef.current = lines
    rangeRef.current = range
  }, [lines, range])
  const ms = intervalMs(interval)

  const candles = useMemo(() => toCandles(series, ms, now - 140 * ms, now, { t: now, p: livePrice }), [series, ms, now, livePrice])

  useEffect(() => {
    if (!box.current) return
    const chart = createChart(box.current, {
      autoSize: true,
      layout: { background: { type: ColorType.Solid, color: '#ffffff' }, textColor: '#6b7280', fontFamily: 'Inter, ui-sans-serif, system-ui, sans-serif', fontSize: 12, attributionLogo: true },
      grid: { vertLines: { visible: false }, horzLines: { color: '#f1f2f4' } },
      rightPriceScale: { borderVisible: false, scaleMargins: { top: 0.08, bottom: 0.08 } },
      timeScale: { borderVisible: false, rightOffset: 18, timeVisible: true, secondsVisible: false },
      crosshair: { mode: CrosshairMode.Magnet },
      localization: { locale: getLocale(), priceFormatter: (p: number) => formatNumber(p, market.decimals) },
      handleScroll: true,
      handleScale: true,
    })
    chartRef.current = chart
    const autoscaleInfoProvider = (original: () => { priceRange: { minValue: number; maxValue: number } | null } | null) => {
      const r = original()
      const prices = [...linesRef.current.map((l) => l.price), ...(rangeRef.current ? [rangeRef.current.low, rangeRef.current.high] : [])]
      if (!r || !r.priceRange || !prices.length) return r
      return { ...r, priceRange: { minValue: Math.min(r.priceRange.minValue, ...prices), maxValue: Math.max(r.priceRange.maxValue, ...prices) } }
    }
    seriesRef.current = chart.addSeries(CandlestickSeries, { upColor: '#059669', downColor: '#dc2626', borderUpColor: '#059669', borderDownColor: '#dc2626', wickUpColor: '#059669', wickDownColor: '#dc2626', autoscaleInfoProvider, priceFormat: { type: 'price', precision: market.decimals, minMove: Math.pow(10, -market.decimals) } })
    histRef.current = chart.addSeries(LineSeries, { color: '#0b1220', lineWidth: 2, lineStyle: LineStyle.Dashed, priceLineVisible: false, lastValueVisible: false, crosshairMarkerVisible: false })
    const onMove = (p: MouseEventParams) => {
      const s = seriesRef.current
      if (!s || !p.time) return setLegend(null)
      const d = p.seriesData.get(s) as { open: number; high: number; low: number; close: number } | undefined
      setLegend(d ? { time: fromTime(p.time), c: { t: 0, ...d } } : null)
    }
    chart.subscribeCrosshairMove(onMove)
    return () => {
      chart.unsubscribeCrosshairMove(onMove)
      chart.remove()
      chartRef.current = null
    }
  }, [market.decimals])

  useEffect(() => {
    const s = seriesRef.current
    if (!s) return
    const data: ({ time: UTCTimestamp; open: number; high: number; low: number; close: number } | { time: UTCTimestamp })[] = candles.map((c) => ({ time: toTime(c.t), open: c.open, high: c.high, low: c.low, close: c.close }))
    // Empty slots for the forecast horizon: no invented candles.
    const last = candles[candles.length - 1]?.t ?? now
    for (let t = last + ms, n = 0; t <= now + horizonMs && n < 300; t += ms, n++) data.push({ time: toTime(t) })
    s.setData(data as never)
    histRef.current?.setData(targetHistory.filter((h) => h.t >= (candles[0]?.t ?? 0)).map((h) => ({ time: toTime(bucketOf(h.t, ms)), value: h.price })).filter((x, i, a) => i === 0 || x.time > a[i - 1].time) as never)
    try {
      chartRef.current?.timeScale().setVisibleRange({ from: toTime(Math.max(candles[0]?.t ?? now, now - 80 * ms)), to: toTime(now + horizonMs) })
    } catch {
      chartRef.current?.timeScale().fitContent()
    }
  }, [candles, ms, now, horizonMs, targetHistory])

  useEffect(() => {
    const s = seriesRef.current
    if (!s) return
    priceLines.current.forEach((l) => s.removePriceLine(l))
    priceLines.current = lines.map((l) => s.createPriceLine({ price: l.price, color: l.color, lineWidth: (l.width ?? 1) as 1, lineStyle: l.style === 'solid' ? LineStyle.Solid : l.style === 'dotted' ? LineStyle.Dotted : LineStyle.Dashed, axisLabelVisible: false, title: '' }))
  }, [lines, interval])

  useEffect(() => {
    let raf = 0
    let prev = ''
    const tick = () => {
      const chart = chartRef.current
      const s = seriesRef.current
      if (chart && s) {
        const pane = chart.paneSize()
        const nowX = chart.timeScale().timeToCoordinate(toTime(bucketOf(now, ms)))
        const raw = linesRef.current.map((l) => s.priceToCoordinate(l.price) ?? -999)
        const ys = spreadLabels(raw, 20, 10, pane.height - 10)
        const r = rangeRef.current
        const band = r ? ([s.priceToCoordinate(r.high) ?? 0, s.priceToCoordinate(r.low) ?? 0] as [number, number]) : null
        const next = { nowX, paneW: pane.width, paneH: pane.height, axisW: Math.max(0, (box.current?.clientWidth ?? pane.width) - pane.width), band, labels: linesRef.current.map((l, i) => ({ key: l.key, text: `${l.label} ${formatNumber(l.price, market.decimals)}`, y: ys[i], color: l.color })) }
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
  }, [now, ms, market.decimals])

  useEffect(() => {
    if (!full) return
    const onKey = (e: KeyboardEvent) => e.key === 'Escape' && setFull(false)
    window.addEventListener('keydown', onKey)
    return () => window.removeEventListener('keydown', onKey)
  }, [full])

  const shown = legend?.c ?? candles[candles.length - 1]
  return (
    <section aria-label="Consensus chart" className={cx('bg-white', full ? 'fixed inset-0 z-50 flex flex-col p-3' : 'rounded-3xl bg-card p-2')} data-testid="consensus-chart">
      <div className={cx('flex flex-col rounded-2xl bg-white', full && 'flex-1')}>
        <div className="px-3 pt-2 text-sm font-medium text-muted">Chart interval</div>
        <div className="flex items-center gap-2 px-3 pt-1.5">
          <div className="flex gap-1 rounded-xl bg-card p-1" role="radiogroup" aria-label="Chart interval">
            {INTERVALS.map((i) => (
              <button key={i.id} type="button" role="radio" aria-checked={interval === i.id} onClick={() => setInterval_(i.id)} className={cx('h-9 min-w-10 rounded-lg px-2.5 text-sm font-semibold', interval === i.id ? 'bg-white text-ink shadow-sm ring-1 ring-line' : 'text-muted')}>{i.id}</button>
            ))}
          </div>
          <button type="button" aria-label={full ? 'Exit full screen' : 'Full screen'} onClick={() => setFull(!full)} className="ml-auto flex h-11 w-11 items-center justify-center rounded-xl bg-card text-lg">{full ? '✕' : '⤢'}</button>
        </div>
        <div className="flex flex-wrap items-baseline gap-x-3 px-4 pt-2 text-sm text-muted">
          {shown && <span className="num font-semibold text-ink">{formatMarketPrice(market, shown.close)}</span>}
          <span>{formatDateTime(legend?.time ?? now)}</span>
        </div>
        <div className={cx('relative mt-1', full ? 'flex-1' : 'h-[340px]')}>
          <div ref={box} className="absolute inset-0" />
          <div className="pointer-events-none absolute inset-0 z-10 overflow-hidden" aria-hidden data-testid="consensus-overlay">
            {overlay.nowX != null && overlay.nowX < overlay.paneW && (
              <>
                <div className="absolute top-0 bg-gray-50/80" style={{ left: overlay.nowX, width: Math.max(0, overlay.paneW - overlay.nowX), height: overlay.paneH }} />
                {overlay.band && <div className="absolute bg-gray-300/40" style={{ left: overlay.nowX, width: Math.max(0, overlay.paneW - overlay.nowX), top: Math.min(...overlay.band), height: Math.abs(overlay.band[1] - overlay.band[0]) }} />}
                <div className="absolute top-0 border-l border-dashed border-gray-400" style={{ left: overlay.nowX, height: overlay.paneH }} />
                <div className="absolute top-1 rounded-md bg-card px-1.5 py-0.5 text-[11px] font-semibold text-ink" style={{ left: overlay.nowX + 4 }}>Forward-looking · not a price path</div>
              </>
            )}
            {overlay.labels.map((l) => (
              <div key={l.key} className="absolute -translate-y-1/2 whitespace-nowrap rounded-md bg-white/90 px-1.5 text-[12px] font-bold" style={{ top: l.y, right: overlay.axisW + 4, color: l.color }}>{l.text}</div>
            ))}
          </div>
        </div>
        <div className="px-4 pb-3 pt-1 text-xs text-muted">Candles: actual market prices. Dashed black line: history of the consensus target. Gray band: 25–75 % of predicted targets. Simulated data.</div>
      </div>
    </section>
  )
}
