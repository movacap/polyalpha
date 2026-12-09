// PolAlpha — Premium checkout (Supabase Edge Function, Deno).
// POST /functions/v1/stripe-checkout  { trader_id }  (Authorization: user JWT)
//
// Following is free and never goes through here. This only starts an optional
// premium subscription. Price, currency (USD) and commission are read on the
// server: the client never sends an amount. The commission is frozen in the
// subscription metadata so a later admin change never rewrites past terms.
import { createClient } from 'npm:@supabase/supabase-js@2'
import { json, stripe } from '../_shared/stripeApi.ts'

const admin = createClient(Deno.env.get('SUPABASE_URL')!, Deno.env.get('SUPABASE_SERVICE_ROLE_KEY')!, { auth: { persistSession: false } })
const APP_URL = Deno.env.get('APP_URL') ?? 'https://polyalpha-virid.vercel.app'

Deno.serve(async (req) => {
  if (req.method !== 'POST') return json(405, { error: 'Method not allowed' })
  const token = req.headers.get('authorization')?.replace(/^Bearer\s+/i, '')
  const { data: auth } = await admin.auth.getUser(token ?? '')
  if (!auth?.user) return json(401, { error: 'Sign in to subscribe' })

  const { trader_id } = await req.json().catch(() => ({}))
  if (typeof trader_id !== 'string') return json(400, { error: 'trader_id is required' })

  const { data: me } = await admin.from('profiles').select('id, suspended').eq('user_id', auth.user.id).maybeSingle()
  if (!me || me.suspended) return json(403, { error: 'Account not allowed to subscribe' })
  if (me.id === trader_id) return json(400, { error: 'You cannot subscribe to yourself' })

  const { data: trader } = await admin
    .from('profiles')
    .select('id, handle, display_name, premium_enabled, monthly_price_cents, stripe_account_id, suspended')
    .eq('id', trader_id)
    .maybeSingle()
  if (!trader || trader.suspended) return json(404, { error: 'Trader not found' })
  if (!trader.premium_enabled || !trader.monthly_price_cents || !trader.stripe_account_id) {
    return json(409, { error: 'This trader is free to follow and has no premium subscription' })
  }

  const { data: existing } = await admin
    .from('subscriptions')
    .select('status')
    .eq('subscriber_id', me.id)
    .eq('trader_id', trader.id)
    .maybeSingle()
  if (existing?.status === 'active') return json(409, { error: 'Already subscribed' })

  const { data: settings } = await admin.from('platform_settings').select('platform_fee_bps').single()
  const feeBps: number = settings?.platform_fee_bps ?? 2000
  const metadata = { subscriber_id: me.id, trader_id: trader.id, platform_fee_bps: String(feeBps) }

  const session = await stripe('POST', 'checkout/sessions', {
    mode: 'subscription',
    client_reference_id: me.id,
    line_items: [{
      quantity: 1,
      price_data: {
        currency: 'usd',
        unit_amount: trader.monthly_price_cents,
        recurring: { interval: 'month' },
        product_data: { name: `PolAlpha Premium · ${trader.display_name ?? trader.handle}` },
      },
    }],
    subscription_data: {
      application_fee_percent: feeBps / 100,
      transfer_data: { destination: trader.stripe_account_id },
      metadata,
    },
    metadata,
    success_url: `${APP_URL}/feed?tab=premium&checkout=success`,
    cancel_url: `${APP_URL}/trader/${trader.handle}`,
  }, `checkout-${me.id}-${trader.id}-${Math.floor(Date.now() / 60000)}`)

  // Access is granted only by the verified webhook, never by this redirect.
  return json(200, { url: session.url })
})
