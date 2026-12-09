// PolyAlpha — technical level evaluation job (Supabase Edge Function, Deno).
// Scheduled every 15 minutes (Supabase cron → POST /functions/v1/evaluate-levels
// with the service role key). For every Pro prediction whose levels are not all
// finalized, it loads market prices strictly after publication and up to expiry,
// runs the SAME engine as the app (../_shared/levelEngine.ts), writes the
// evaluations, then recomputes the Technical Score of each affected trader.
//
// The database guarantees the rest: locked prices must equal the published
// levels, moves outside the lifetime are refused, finalized rows are immutable,
// and only a backtested methodology can be used.
import { createClient } from 'npm:@supabase/supabase-js@2'
import { barsFromPoints, evaluateLevels, LEVEL_METHOD, type LevelEvaluation } from '../_shared/levelEngine.ts'
import { computeTechnicalScore, TECH_METHOD, type TechItem } from '../_shared/technicalScore.ts'
import type { LevelKey, Levels } from '../_shared/validation.ts'

const supabase = createClient(Deno.env.get('SUPABASE_URL')!, Deno.env.get('SUPABASE_SERVICE_ROLE_KEY')!, {
  auth: { persistSession: false },
})
const json = (status: number, body: unknown) => new Response(JSON.stringify(body), { status, headers: { 'content-type': 'application/json' } })
const KEYS: LevelKey[] = ['r3', 'r2', 'r1', 's1', 's2', 's3']
const FINAL = new Set(['validated', 'broken', 'untested', 'unresolved'])
const BATCH = 200

interface PredRow {
  id: string
  author_id: string
  market_symbol: string
  direction: 'BUY' | 'SELL'
  reference_price: number
  published_at: string
  expires_at: string
  r3: number | null; r2: number | null; r1: number | null; s1: number | null; s2: number | null; s3: number | null
}

/** Median spacing of the price feed = bar length used for the volatility-adjusted thresholds. */
function barLength(ts: number[]) {
  const d = ts.slice(1).map((t, i) => t - ts[i]).sort((a, b) => a - b)
  return d.length ? d[Math.floor(d.length / 2)] : 3600_000
}

function toRow(p: PredRow, l: LevelEvaluation, through: number) {
  const iso = (t: number | null) => (t == null ? null : new Date(t).toISOString())
  return {
    prediction_id: p.id,
    level_key: l.key,
    methodology_version: LEVEL_METHOD.version,
    locked_price: l.price,
    status: l.status,
    first_touch_at: iso(l.firstTouchAt),
    touches: l.touches,
    reaction_at: iso(l.reactionAt),
    max_reaction_pct: l.maxReactionPct,
    was_broken: l.wasBroken,
    broken_at: iso(l.brokenAt),
    inconclusive_tests: l.inconclusiveTests,
    ambiguous: l.ambiguous,
    data_gap: l.dataGap,
    precision: l.precision,
    distance_z: l.distanceZ,
    tolerance: l.tolerance,
    reaction_threshold: l.reactionThreshold,
    break_threshold: l.breakThreshold,
    confirm_bars: l.confirmBars,
    evaluated_through: new Date(through).toISOString(),
    finalized_at: FINAL.has(l.status) ? new Date().toISOString() : null,
  }
}

Deno.serve(async (req) => {
  if (req.headers.get('authorization') !== `Bearer ${Deno.env.get('SUPABASE_SERVICE_ROLE_KEY')}`) return json(401, { error: 'Service role only' })

  // The code must implement exactly the active, backtested methodology.
  const { data: methods } = await supabase.from('evaluation_methodologies').select('version, kind').eq('status', 'active')
  const active = new Map((methods ?? []).map((m) => [m.kind, m.version]))
  if (active.get('levels') !== LEVEL_METHOD.version || active.get('technical_score') !== TECH_METHOD.version) {
    return json(409, { error: 'Active methodology does not match the deployed engine', active: Object.fromEntries(active) })
  }

  const now = Date.now()
  const { data: preds, error } = await supabase
    .from('predictions')
    .select('id, author_id, market_symbol, direction, reference_price, published_at, expires_at, r3, r2, r1, s1, s2, s3')
    .eq('mode', 'pro')
    .lte('published_at', new Date(now).toISOString())
    .order('published_at', { ascending: true })
    .limit(5000)
  if (error) return json(500, { error: error.message })

  const { data: done } = await supabase.from('level_evaluations').select('prediction_id, level_key').eq('methodology_version', LEVEL_METHOD.version).not('finalized_at', 'is', null)
  const finalized = new Set((done ?? []).map((d) => `${d.prediction_id}:${d.level_key}`))
  const todo = (preds as PredRow[]).filter((p) => KEYS.some((k) => p[k] != null && !finalized.has(`${p.id}:${k}`))).slice(0, BATCH)

  const vols = new Map<string, number>()
  const authors = new Set<string>()
  let written = 0
  for (const p of todo) {
    if (!vols.has(p.market_symbol)) {
      const { data } = await supabase.from('markets').select('annual_vol').eq('symbol', p.market_symbol).single()
      vols.set(p.market_symbol, Number(data?.annual_vol))
    }
    const publishedAt = Date.parse(p.published_at)
    const expiresAt = Date.parse(p.expires_at)
    const through = Math.min(now, expiresAt)
    // Strictly after publication, up to expiry: nothing else is ever read.
    const { data: prices } = await supabase
      .from('market_prices')
      .select('ts, price')
      .eq('symbol', p.market_symbol)
      .gt('ts', new Date(publishedAt - 3600_000).toISOString())
      .lte('ts', new Date(through).toISOString())
      .order('ts', { ascending: true })
      .limit(20000)
    const points = (prices ?? []).map((r) => ({ t: Date.parse(r.ts as string), p: Number(r.price) }))
    const levels: Levels = {}
    for (const k of KEYS) if (p[k] != null) levels[k] = Number(p[k])
    const evals = evaluateLevels(
      { direction: p.direction, referencePrice: Number(p.reference_price), levels, publishedAt, expiresAt },
      barsFromPoints(points),
      { annualVol: vols.get(p.market_symbol)!, barMs: barLength(points.map((x) => x.t)), now },
    ).filter((l) => !finalized.has(`${p.id}:${l.key}`))
    if (!evals.length) continue
    const { error: e } = await supabase.from('level_evaluations').upsert(evals.map((l) => toRow(p, l, through)), { onConflict: 'prediction_id,level_key,methodology_version' })
    if (e) console.error(`prediction ${p.id}: ${e.message}`)
    else {
      written += evals.length
      authors.add(p.author_id)
    }
  }

  // Recompute the Technical Score of every trader whose levels changed.
  for (const author of authors) {
    const { data: rows } = await supabase
      .from('level_evaluations')
      .select('*, predictions!inner(id, author_id, market_symbol, published_at, expires_at)')
      .eq('methodology_version', LEVEL_METHOD.version)
      .eq('predictions.author_id', author)
    const byPred = new Map<string, TechItem>()
    for (const r of rows ?? []) {
      const pr = r.predictions as { id: string; author_id: string; market_symbol: string; published_at: string; expires_at: string }
      const item = byPred.get(pr.id) ?? { predictionId: pr.id, traderId: author, market: pr.market_symbol, publishedAt: Date.parse(pr.published_at), expiresAt: Date.parse(pr.expires_at), resolved: Date.parse(pr.expires_at) <= now, levels: [] }
      const t = (v: string | null) => (v ? Date.parse(v) : null)
      item.levels.push({
        key: r.level_key, side: r.level_key.startsWith('r') ? 'resistance' : 'support', price: Number(r.locked_price), status: r.status,
        firstTouchAt: t(r.first_touch_at), touches: r.touches, reactionAt: t(r.reaction_at), maxReactionPct: Number(r.max_reaction_pct),
        wasBroken: r.was_broken, brokenAt: t(r.broken_at), inconclusiveTests: r.inconclusive_tests, ambiguous: r.ambiguous, dataGap: r.data_gap,
        precision: r.precision == null ? null : Number(r.precision), distanceZ: Number(r.distance_z), tolerance: Number(r.tolerance),
        reactionThreshold: Number(r.reaction_threshold), breakThreshold: Number(r.break_threshold), confirmBars: r.confirm_bars, methodVersion: r.methodology_version,
      })
      byPred.set(pr.id, item)
    }
    const s = computeTechnicalScore([...byPred.values()])
    await supabase.from('trader_technical_scores').upsert({
      trader_id: author, methodology_version: TECH_METHOD.version, score: s.score, official: s.official,
      support_accuracy: s.supportAccuracy, resistance_accuracy: s.resistanceAccuracy, reaction: s.reaction, precision: s.precision,
      difficulty: s.difficulty, consistency: s.consistency, coverage: s.coverage, per_level: s.perLevel,
      levels_published: s.published, levels_tested: s.tested, levels_validated: s.validated, levels_broken: s.broken,
      levels_untested: s.untested, levels_unresolved: s.unresolved, eligible_tests: s.eligibleTests, computed_at: new Date().toISOString(),
    }, { onConflict: 'trader_id,methodology_version' })
  }

  return json(200, { evaluated: todo.length, levelsWritten: written, tradersRescored: authors.size, methodology: [LEVEL_METHOD.version, TECH_METHOD.version] })
})
