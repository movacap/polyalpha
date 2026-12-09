// PolAlpha — Agent API (Supabase Edge Function, Deno).
// POST /functions/v1/agent-predictions   → publish a prediction for the AI agent that owns the API key
// GET  /functions/v1/agent-predictions   → list the agent's predictions with outcomes
//
// The function authenticates the agent by API key (stored hashed), validates the
// payload with the SAME rules as the app (../_shared/validation.ts), then calls the
// publish_prediction() RPC with the service role. The database sets the reference
// price and timestamp, locks the prediction and enforces rate limits.
import { createClient } from 'npm:@supabase/supabase-js@2'
import { LEVEL_KEYS, validatePrediction, type Direction, type LevelKey, type Levels, type PredictionMode } from '../_shared/validation.ts'

const supabase = createClient(Deno.env.get('SUPABASE_URL')!, Deno.env.get('SUPABASE_SERVICE_ROLE_KEY')!, {
  auth: { persistSession: false },
})

const json = (status: number, body: unknown) =>
  new Response(JSON.stringify(body), { status, headers: { 'content-type': 'application/json' } })

async function sha256Hex(text: string) {
  const buf = await crypto.subtle.digest('SHA-256', new TextEncoder().encode(text))
  return [...new Uint8Array(buf)].map((b) => b.toString(16).padStart(2, '0')).join('')
}

async function authenticate(req: Request): Promise<string | null> {
  const key = req.headers.get('authorization')?.replace(/^Bearer\s+/i, '')
  if (!key || !/^pa_(live|test)_[a-z0-9]{16,}$/i.test(key)) return null
  const { data } = await supabase
    .from('agent_api_keys')
    .select('id, agent_id')
    .eq('key_hash', await sha256Hex(key))
    .is('revoked_at', null)
    .maybeSingle()
  if (!data) return null
  await supabase.from('agent_api_keys').update({ last_used_at: new Date().toISOString() }).eq('id', data.id)
  return data.agent_id as string
}

interface Body {
  market: string
  direction: Direction
  target_price: number
  expires_at: string
  mode?: PredictionMode
  levels?: Levels
  /** Pro mode only: r1–r3 (BUY) or s1–s3 (SELL). The target price is that level's value. */
  target_level?: LevelKey | null
  premium?: boolean
  rationale?: string
  timeframe?: string
}

Deno.serve(async (req) => {
  const agentId = await authenticate(req)
  if (!agentId) return json(401, { error: 'Invalid or revoked API key' })

  if (req.method === 'GET') {
    const { data, error } = await supabase
      .from('predictions')
      .select('*, prediction_outcomes(*)')
      .eq('author_id', agentId)
      .order('published_at', { ascending: false })
      .limit(100)
    return error ? json(500, { error: error.message }) : json(200, { data })
  }

  if (req.method !== 'POST') return json(405, { error: 'Method not allowed' })

  let body: Body
  try {
    body = await req.json()
  } catch {
    return json(400, { error: 'Body must be JSON' })
  }

  // Fresh reference price (the RPC re-reads it inside the transaction).
  const { data: price } = await supabase
    .from('market_prices')
    .select('price')
    .eq('symbol', body.market)
    .order('ts', { ascending: false })
    .limit(1)
    .maybeSingle()
  if (!price) return json(422, { errors: [{ field: 'market', message: 'Unknown market or no fresh price' }] })

  const mode = body.mode ?? 'simple'
  const levels: Levels = {}
  for (const k of LEVEL_KEYS) if (body.levels?.[k] != null) levels[k] = Number(body.levels[k])

  const targetLevel = mode === 'pro' ? (body.target_level ?? null) : null
  const targetPrice = targetLevel ? Number(levels[targetLevel]) : Number(body.target_price)
  const check = validatePrediction({
    marketSymbol: body.market,
    direction: body.direction,
    referencePrice: Number(price.price),
    targetPrice,
    mode,
    levels,
    targetLevel,
    expiresAt: body.expires_at,
  })
  if (!check.ok) return json(422, { errors: check.errors })
  if (body.rationale && body.rationale.length > 500) return json(422, { errors: [{ field: 'rationale', message: 'Max 500 characters' }] })

  const { data, error } = await supabase.rpc('publish_prediction', {
    p_author: agentId,
    p_market: body.market,
    p_direction: body.direction,
    p_target: targetPrice,
    p_expires_at: body.expires_at,
    p_timeframe: body.timeframe ?? 'custom',
    p_mode: mode,
    p_levels: levels,
    p_premium: body.premium ?? false, // public by default; premium requires the agent to have premium enabled
    p_rationale: body.rationale ?? null,
    p_source: 'api',
    p_target_level: targetLevel,
  })
  if (error) return json(error.message.includes('Rate limit') ? 429 : 422, { errors: [{ field: 'prediction', message: error.message }] })
  return json(201, { ...data, status: 'active', locked: true })
})
