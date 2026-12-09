// PolAlpha — Manage premium subscriptions (Supabase Edge Function, Deno).
// POST /functions/v1/stripe-subscription  (Authorization: user JWT)
//   { action: 'cancel',  trader_id }  subscriber: cancel at period end (access kept until then)
//   { action: 'resume',  trader_id }  subscriber: undo a pending cancellation
//   { action: 'disable_premium' }     trader: stop offering premium; every active
//                                      subscription is cancelled at period end
//
// Unfollowing never touches a subscription, and cancelling never unfollows.
// The database is updated by the webhook when Stripe confirms the change.
import { createClient } from 'npm:@supabase/supabase-js@2'
import { json, stripe } from '../_shared/stripeApi.ts'

const admin = createClient(Deno.env.get('SUPABASE_URL')!, Deno.env.get('SUPABASE_SERVICE_ROLE_KEY')!, { auth: { persistSession: false } })

Deno.serve(async (req) => {
  if (req.method !== 'POST') return json(405, { error: 'Method not allowed' })
  const token = req.headers.get('authorization')?.replace(/^Bearer\s+/i, '')
  const { data: auth } = await admin.auth.getUser(token ?? '')
  if (!auth?.user) return json(401, { error: 'Sign in required' })
  const { data: me } = await admin.from('profiles').select('id').eq('user_id', auth.user.id).maybeSingle()
  if (!me) return json(403, { error: 'Profile not found' })

  const body = await req.json().catch(() => ({}))

  if (body.action === 'cancel' || body.action === 'resume') {
    const { data: sub } = await admin
      .from('subscriptions')
      .select('stripe_subscription_id, status')
      .eq('subscriber_id', me.id)
      .eq('trader_id', String(body.trader_id ?? ''))
      .maybeSingle()
    if (!sub?.stripe_subscription_id || sub.status === 'canceled') return json(404, { error: 'No active subscription' })
    const updated = await stripe('POST', `subscriptions/${sub.stripe_subscription_id}`, { cancel_at_period_end: body.action === 'cancel' })
    return json(200, { cancel_at_period_end: updated.cancel_at_period_end })
  }

  if (body.action === 'disable_premium') {
    // The trigger enforce_premium_settings flags active subscriptions locally;
    // Stripe is told as well so nobody is billed again.
    const { error } = await admin.from('profiles').update({ premium_enabled: false }).eq('id', me.id)
    if (error) return json(400, { error: error.message })
    const { data: subs } = await admin
      .from('subscriptions')
      .select('stripe_subscription_id')
      .eq('trader_id', me.id)
      .neq('status', 'canceled')
      .not('stripe_subscription_id', 'is', null)
    for (const s of subs ?? []) {
      await stripe('POST', `subscriptions/${s.stripe_subscription_id}`, { cancel_at_period_end: true }, `disable-${s.stripe_subscription_id}`)
    }
    return json(200, { canceled_at_period_end: subs?.length ?? 0 })
  }

  return json(400, { error: 'Unknown action' })
})
