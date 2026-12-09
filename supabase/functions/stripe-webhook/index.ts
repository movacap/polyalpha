// PolAlpha — Stripe webhook (Supabase Edge Function, Deno). Deploy with --no-verify-jwt.
// The only writer of subscriptions and payments. Every event is:
//   1. verified against STRIPE_WEBHOOK_SECRET (raw body, 5-minute tolerance),
//   2. recorded in stripe_events (idempotency: a processed event is skipped),
//   3. turned into database operations by planEvent() (../_shared/stripe.ts),
//   4. marked processed. On error the function answers 500 and Stripe retries.
import { createClient } from 'npm:@supabase/supabase-js@2'
import { feeSplit, planEvent, verifyStripeSignature, type DbOp } from '../_shared/stripe.ts'
import { json } from '../_shared/stripeApi.ts'

const db = createClient(Deno.env.get('SUPABASE_URL')!, Deno.env.get('SUPABASE_SERVICE_ROLE_KEY')!, { auth: { persistSession: false } })

async function subscriptionByStripeId(id: string) {
  const { data, error } = await db.from('subscriptions').select('id, platform_fee_bps').eq('stripe_subscription_id', id).maybeSingle()
  if (error) throw error
  // Events can arrive out of order: fail so Stripe retries once the subscription exists.
  if (!data) throw new Error(`subscription ${id} not recorded yet`)
  return data
}

async function apply(op: DbOp) {
  switch (op.kind) {
    case 'upsert_subscription': {
      const { error } = await db.from('subscriptions').upsert({
        subscriber_id: op.subscriberId,
        trader_id: op.traderId,
        stripe_subscription_id: op.stripeSubscriptionId,
        stripe_customer_id: op.stripeCustomerId,
        status: op.status,
        price_cents: op.priceCents,
        platform_fee_bps: op.platformFeeBps,
        current_period_end: op.currentPeriodEnd,
        cancel_at_period_end: op.cancelAtPeriodEnd,
        canceled_at: op.canceledAt,
      }, { onConflict: 'subscriber_id,trader_id' })
      if (error) throw error
      // Subscribing also follows (following is free and independent afterwards).
      if (op.status === 'active') {
        await db.from('follows').upsert({ follower_id: op.subscriberId, trader_id: op.traderId }, { onConflict: 'follower_id,trader_id', ignoreDuplicates: true })
      }
      return
    }
    case 'record_payment': {
      const sub = await subscriptionByStripeId(op.stripeSubscriptionId)
      const split = op.status === 'paid' ? feeSplit(op.amountCents, sub.platform_fee_bps) : { platformFeeCents: 0, traderNetCents: 0 }
      const { error } = await db.from('subscription_payments').upsert({
        subscription_id: sub.id,
        stripe_invoice_id: op.stripeInvoiceId,
        amount_cents: op.status === 'paid' ? op.amountCents : 0,
        platform_fee_cents: split.platformFeeCents,
        trader_net_cents: split.traderNetCents,
        status: op.status,
      }, { onConflict: 'stripe_invoice_id' })
      if (error) throw error
      return
    }
    case 'set_status': {
      const { error } = await db.from('subscriptions').update({ status: op.status }).eq('stripe_subscription_id', op.stripeSubscriptionId)
      if (error) throw error
      return
    }
    case 'refund': {
      const { data: pay, error: e1 } = await db.from('subscription_payments').select('id, amount_cents').eq('stripe_invoice_id', op.stripeInvoiceId).maybeSingle()
      if (e1) throw e1
      if (!pay) throw new Error(`payment ${op.stripeInvoiceId} not recorded yet`)
      const refunded = Math.min(op.refundedCents, pay.amount_cents)
      const { error } = await db.from('subscription_payments')
        .update({ refunded_cents: refunded, status: refunded >= pay.amount_cents ? 'refunded' : 'partially_refunded' })
        .eq('id', pay.id)
      if (error) throw error
      return
    }
    case 'ignore':
      return
  }
}

Deno.serve(async (req) => {
  if (req.method !== 'POST') return json(405, { error: 'Method not allowed' })
  const raw = await req.text()
  const ok = await verifyStripeSignature(raw, req.headers.get('stripe-signature'), Deno.env.get('STRIPE_WEBHOOK_SECRET') ?? '')
  if (!ok) return json(400, { error: 'Invalid signature' })

  const event = JSON.parse(raw)
  const { data: seen } = await db.from('stripe_events').select('processed_at').eq('id', event.id).maybeSingle()
  if (seen?.processed_at) return json(200, { received: true, duplicate: true })
  if (!seen) {
    const { error } = await db.from('stripe_events').insert({ id: event.id, type: event.type })
    if (error && error.code !== '23505') return json(500, { error: 'Could not record event' })
  }

  try {
    for (const op of planEvent(event)) await apply(op)
  } catch (e) {
    console.error('stripe-webhook', event.type, event.id, e)
    return json(500, { error: 'Processing failed, Stripe will retry' })
  }
  await db.from('stripe_events').update({ processed_at: new Date().toISOString() }).eq('id', event.id)
  return json(200, { received: true })
})
