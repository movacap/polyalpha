/**
 * Draws a Verified Trader Card on a canvas, in one of four social formats.
 * Design: PolAlpha design system (white page, light gray panels, white inner
 * fields, large numbers, green/red only for meaning). No gradients, no dark
 * backgrounds.
 */
import QRCode from 'qrcode'
import { formatDate, formatNumber } from './format'
import { CARD_FORMATS, type CardFormat, type TraderCardPayload } from './traderCard'

const INK = '#0b1220'
const MUTED = '#6b7280'
const CARD = '#f2f3f4'
const BUY = '#059669'
const SELL = '#dc2626'
const AMBER_BG = '#fffbeb'
const AMBER = '#b45309'
const FONT = 'Inter, ui-sans-serif, system-ui, -apple-system, "Segoe UI", Roboto, Arial, sans-serif'

type Ctx = CanvasRenderingContext2D
interface Rect { x: number; y: number; w: number; h: number }

function font(ctx: Ctx, size: number, weight = 600) {
  ctx.font = `${weight} ${Math.round(size)}px ${FONT}`
}

function round(ctx: Ctx, r: Rect, radius: number, fill: string) {
  ctx.beginPath()
  ctx.roundRect(r.x, r.y, r.w, r.h, radius)
  ctx.fillStyle = fill
  ctx.fill()
}

/** Writes text shrunk to fit maxW. Returns the drawn width. */
function text(ctx: Ctx, s: string, x: number, y: number, size: number, opts: { weight?: number; color?: string; maxW?: number; align?: CanvasTextAlign } = {}) {
  let sz = size
  font(ctx, sz, opts.weight)
  if (opts.maxW) while (ctx.measureText(s).width > opts.maxW && sz > 10) font(ctx, --sz, opts.weight)
  ctx.fillStyle = opts.color ?? INK
  ctx.textAlign = opts.align ?? 'left'
  ctx.textBaseline = 'alphabetic'
  ctx.fillText(s, x, y)
  return ctx.measureText(s).width
}

function chip(ctx: Ctx, s: string, x: number, y: number, size: number, bg: string, color: string, align: 'left' | 'right' = 'left') {
  font(ctx, size, 700)
  const w = ctx.measureText(s).width + size * 1.2
  const h = size * 1.9
  const left = align === 'right' ? x - w : x
  round(ctx, { x: left, y, w, h }, h / 2, bg)
  text(ctx, s, left + w / 2, y + h * 0.68, size, { weight: 700, color, align: 'center' })
  return w
}

function logo(ctx: Ctx, x: number, y: number, size: number) {
  font(ctx, size, 800)
  ctx.textAlign = 'left'
  ctx.fillStyle = INK
  ctx.fillText('Pol', x, y)
  const w = ctx.measureText('Pol').width
  ctx.fillStyle = BUY
  ctx.fillText('Alpha', x + w, y)
}

function gauge(ctx: Ctx, r: Rect, p: TraderCardPayload, u: number) {
  round(ctx, r, 36 * u, CARD)
  const inner = { x: r.x + 14 * u, y: r.y + 14 * u, w: r.w - 28 * u, h: r.h - 28 * u }
  round(ctx, inner, 26 * u, '#ffffff')
  const radius = Math.min(inner.w * 0.38, inner.h * 0.5)
  const cx = inner.x + inner.w / 2
  const cy = inner.y + inner.h * 0.18 + radius
  const s = Math.max(0, Math.min(100, p.score))
  const tone = s >= 70 ? BUY : s >= 50 ? '#10b981' : s >= 35 ? '#f59e0b' : SELL
  ctx.lineCap = 'round'
  ctx.lineWidth = radius * 0.16
  ctx.strokeStyle = '#e5e7eb'
  ctx.beginPath()
  ctx.arc(cx, cy, radius, Math.PI, 2 * Math.PI)
  ctx.stroke()
  ctx.strokeStyle = tone
  ctx.beginPath()
  ctx.arc(cx, cy, radius, Math.PI, Math.PI + (s / 100) * Math.PI)
  ctx.stroke()
  text(ctx, formatNumber(s, 1), cx, cy - radius * 0.12, radius * 0.5, { weight: 800, align: 'center' })
  text(ctx, '/ 100', cx, cy + radius * 0.12, radius * 0.14, { color: MUTED, align: 'center' })
  const labelY = cy + radius * 0.36
  text(ctx, 'PolAlpha Score', cx, labelY, Math.max(20 * u, radius * 0.15), { weight: 700, color: MUTED, align: 'center' })
  if (p.provisional) {
    const sz = 22 * u
    font(ctx, sz, 700)
    const w = ctx.measureText('Provisional · not official').width + sz * 1.2
    chip(ctx, 'Provisional · not official', cx - w / 2, labelY + 14 * u, sz, AMBER_BG, AMBER)
  }
}

function metrics(ctx: Ctx, r: Rect, p: TraderCardPayload, u: number, cols: number) {
  const pct = (v: number | null) => (v == null ? '—' : `${formatNumber(v, 1)} %`)
  const items: { label: string; value: string; sub?: string; tone?: string }[] = [
    { label: 'Directions correct', value: pct(p.directionPct) },
    { label: 'Targets hit', value: pct(p.targetPct) },
    { label: 'Support accuracy', value: pct(p.supportPct), tone: p.supportPct == null ? undefined : SELL },
    { label: 'Resistance accuracy', value: pct(p.resistancePct), tone: p.resistancePct == null ? undefined : BUY },
    { label: 'Technical Score', value: p.technicalScore == null ? '—' : formatNumber(p.technicalScore, 1), sub: p.technicalScore == null ? 'not enough tests' : p.technicalProvisional ? 'provisional' : 'official' },
    { label: 'World rank', value: p.rank ? `#${formatNumber(p.rank)}` : '—', sub: p.rank ? `of ${formatNumber(p.rankedOf)}` : p.provisional ? 'after provisional period' : undefined },
  ]
  round(ctx, r, 36 * u, CARD)
  const gap = 12 * u
  const pad = 14 * u
  const rows = Math.ceil(items.length / cols)
  const tw = (r.w - pad * 2 - gap * (cols - 1)) / cols
  const th = (r.h - pad * 2 - gap * (rows - 1)) / rows
  items.forEach((it, i) => {
    const x = r.x + pad + (i % cols) * (tw + gap)
    const y = r.y + pad + Math.floor(i / cols) * (th + gap)
    round(ctx, { x, y, w: tw, h: th }, 24 * u, '#ffffff')
    const ls = Math.min(26 * u, th * 0.2)
    text(ctx, it.label, x + 20 * u, y + th * 0.3, ls, { color: MUTED, maxW: tw - 40 * u })
    text(ctx, it.value, x + 20 * u, y + th * 0.7, Math.min(58 * u, th * 0.38), { weight: 800, color: it.tone ?? INK, maxW: tw - 40 * u })
    if (it.sub) text(ctx, it.sub, x + 20 * u, y + th * 0.9, ls * 0.8, { color: MUTED, maxW: tw - 40 * u })
  })
}

function qr(ctx: Ctx, url: string, x: number, y: number, size: number) {
  const q = QRCode.create(url, { errorCorrectionLevel: 'M' })
  const n = q.modules.size
  const quiet = 2
  const cell = size / (n + quiet * 2)
  ctx.fillStyle = '#ffffff'
  ctx.fillRect(x, y, size, size)
  ctx.fillStyle = INK
  for (let r = 0; r < n; r++) for (let c = 0; c < n; c++) if (q.modules.get(r, c)) ctx.fillRect(x + (c + quiet) * cell, y + (r + quiet) * cell, Math.ceil(cell), Math.ceil(cell))
}

function footer(ctx: Ctx, r: Rect, p: TraderCardPayload, u: number, url: string) {
  round(ctx, r, 36 * u, CARD)
  const qs = r.h - 28 * u
  round(ctx, { x: r.x + 14 * u, y: r.y + 14 * u, w: qs, h: qs }, 20 * u, '#ffffff')
  qr(ctx, url, r.x + 14 * u + qs * 0.06, r.y + 14 * u + qs * 0.06, qs * 0.88)
  const tx = r.x + qs + 40 * u
  const tw = r.w - qs - 60 * u
  const line = r.h / 5
  text(ctx, `Verification ID ${p.verificationId}`, tx, r.y + line * 1.25, 28 * u, { weight: 800, maxW: tw })
  text(ctx, `${formatNumber(p.resolved)} resolved predictions · ${p.period}`, tx, r.y + line * 2.2, 24 * u, { color: MUTED, maxW: tw })
  text(ctx, `Generated ${formatDate(p.generatedAt)} · updated live on PolAlpha`, tx, r.y + line * 3.05, 24 * u, { color: MUTED, maxW: tw })
  text(ctx, 'Prediction accuracy, not investment returns.', tx, r.y + line * 3.9, 24 * u, { color: MUTED, maxW: tw })
  text(ctx, 'Predict. Prove. Earn.', tx, r.y + line * 4.65, 26 * u, { weight: 800, color: BUY, maxW: tw })
}

function header(ctx: Ctx, x: number, y: number, w: number, u: number, p: TraderCardPayload) {
  logo(ctx, x, y + 52 * u, 58 * u)
  const badge = p.simulated ? 'SIMULATED DATA' : 'VERIFIED PREDICTION PERFORMANCE'
  chip(ctx, badge, x + w, y + 8 * u, 22 * u, p.simulated ? AMBER_BG : '#ecfdf5', p.simulated ? AMBER : BUY, 'right')
}

function identity(ctx: Ctx, x: number, y: number, w: number, u: number, p: TraderCardPayload, size = 66) {
  text(ctx, p.name, x, y + size * u, size * u, { weight: 800, maxW: w })
  const sub = `@${p.handle} · ${p.kind === 'ai' ? 'AI Trader' : 'Human Trader'}`
  text(ctx, sub, x, y + size * u + 46 * u, 32 * u, { color: MUTED, maxW: w })
  text(ctx, 'Verified Prediction Performance', x, y + size * u + 92 * u, 30 * u, { weight: 700, color: BUY, maxW: w })
}

/** Draws the card. `url` is encoded in the QR code (public profile + verification id). */
export function drawTraderCard(ctx: Ctx, p: TraderCardPayload, format: CardFormat, url: string) {
  const f = CARD_FORMATS.find((x) => x.id === format)!
  const { w, h } = f
  ctx.clearRect(0, 0, w, h)
  ctx.fillStyle = '#ffffff'
  ctx.fillRect(0, 0, w, h)

  if (format === 'landscape') {
    const u = h / 900
    const m = 40 * u
    header(ctx, m, m, w - 2 * m, u * 1.15, p)
    const leftW = w * 0.36
    identity(ctx, m, m + 90 * u, leftW, u, p, 60)
    gauge(ctx, { x: m, y: m + 300 * u, w: leftW, h: h - m * 2 - 300 * u }, p, u)
    const rx = m * 2 + leftW
    const rw = w - rx - m
    metrics(ctx, { x: rx, y: m + 100 * u, w: rw, h: 470 * u }, p, u, 3)
    footer(ctx, { x: rx, y: m + 590 * u, w: rw, h: h - m * 2 - 590 * u }, p, u, url)
    return
  }

  const u = w / 1080
  const m = 60 * u
  const cw = w - 2 * m
  header(ctx, m, m, cw, u, p)
  if (format === 'square') {
    identity(ctx, m, m + 100 * u, cw, u, p, 62)
    const top = m + 300 * u
    const fh = 210 * u
    const body = h - top - fh - m - 24 * u
    gauge(ctx, { x: m, y: top, w: cw * 0.42, h: body }, p, u)
    metrics(ctx, { x: m + cw * 0.42 + 24 * u, y: top, w: cw * 0.58 - 24 * u, h: body }, p, u, 2)
    footer(ctx, { x: m, y: h - m - fh, w: cw, h: fh }, p, u, url)
    return
  }
  const story = format === 'story'
  const top0 = story ? m + 200 * u : m + 110 * u
  identity(ctx, m, top0, cw, u, p, story ? 80 : 66)
  const gTop = top0 + (story ? 260 * u : 220 * u)
  const gH = story ? 520 * u : 400 * u
  gauge(ctx, { x: m, y: gTop, w: cw, h: gH }, p, u)
  const fh = story ? 260 * u : 220 * u
  const mTop = gTop + gH + 24 * u
  const mH = h - mTop - fh - m - 24 * u - (story ? 140 * u : 0)
  metrics(ctx, { x: m, y: mTop, w: cw, h: mH }, p, u, 2)
  footer(ctx, { x: m, y: mTop + mH + 24 * u, w: cw, h: fh }, p, u, url)
  if (story) text(ctx, 'Scan to verify on PolAlpha', w / 2, h - m - 40 * u, 34 * u, { weight: 700, color: MUTED, align: 'center' })
}

/** Renders the card to a PNG data URL (browser only). */
export async function renderTraderCard(p: TraderCardPayload, format: CardFormat, url: string): Promise<{ dataUrl: string; blob: Blob | null }> {
  const f = CARD_FORMATS.find((x) => x.id === format)!
  const canvas = document.createElement('canvas')
  canvas.width = f.w
  canvas.height = f.h
  const ctx = canvas.getContext('2d')
  if (!ctx) throw new Error('Canvas is not available')
  if (document.fonts?.ready) await document.fonts.ready
  drawTraderCard(ctx, p, format, url)
  const blob = await new Promise<Blob | null>((res) => (canvas.toBlob ? canvas.toBlob(res, 'image/png') : res(null)))
  return { dataUrl: canvas.toDataURL('image/png'), blob }
}
