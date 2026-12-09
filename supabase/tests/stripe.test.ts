// Pure Stripe helpers used by the stripe-* Edge Functions.
import { describe, expect, it } from 'vitest'
import { feeSplit, formEncode, hmacSha256Hex, mapStatus, planEvent, verifyStripeSignature } from '../functions/_shared/stripe.ts'

const SECRET = 'whsec_test_secret'
const NOW = 1_765_000_000

async function header(body: string, t = NOW, secret = SECRET) {
  return `t=${t},v1=${await hmacSha256Hex(secret, `${t}.${body}`)}`
}

describe('fee split', () => {
  it('takes the commission frozen at checkout, rounding to the trader', () => {
    expect(feeSplit(1999, 2000)).toEqual({ platformFeeCents: 399, traderNetCents: 1600 })
    expect(feeSplit(999, 2000)).toEqual({ platformFeeCents: 199, traderNetCents: 800 })
    expect(feeSplit(5000, 1500)).toEqual({ platformFeeCents: 750, traderNetCents: 4250 })
  })
})

describe('status mapping', () => {
  it('only active and trialing grant access', () => {
    expect(mapStatus('active')).toBe('active')
    expect(mapStatus('trialing')).toBe('active')
    for (const s of ['past_due', 'unpaid', 'incomplete', 'paused']) expect(mapStatus(s)).toBe('past_due')
    expect(mapStatus('canceled')).toBe('canceled')
    expect(mapStatus('incomplete_expired')).toBe('canceled')
  })
})

describe('webhook signature', () => {
  const body = JSON.stringify({ id: 'evt_1', type: 'invoice.paid' })
  it('accepts a valid signature', async () => {
    expect(await verifyStripeSignature(body, await header(body), SECRET, NOW)).toBe(true)
  })
  it('rejects a tampered body, a wrong secret, a missing header and an old timestamp', async () => {
    const h = await header(body)
    expect(await verifyStripeSignature(body + ' ', h, SECRET, NOW)).toBe(false)
    expect(await verifyStripeSignature(body, await header(body, NOW, 'whsec_other'), SECRET, NOW)).toBe(false)
    expect(await verifyStripeSignature(body, null, SECRET, NOW)).toBe(false)
    expect(await verifyStripeSignature(body, await header(body, NOW - 600), SECRET, NOW)).toBe(false)
  })
})

describe('event planning', () => {
  const sub = {
    id: 'sub_1',
    status: 'active',
    customer: 'cus_1',
    cancel_at_period_end: false,
    canceled_at: null,
    metadata: { subscriber_id: 'u1', trader_id: 't1', platform_fee_bps: '2000' },
    items: { data: [{ price: { unit_amount: 1999 }, current_period_end: NOW + 30 * 86400 }] },
  }

  it('maps subscription lifecycle events', () => {
    const [op] = planEvent({ type: 'customer.subscription.created', data: { object: sub } })
    expect(op).toMatchObject({ kind: 'upsert_subscription', subscriberId: 'u1', traderId: 't1', status: 'active', priceCents: 1999, platformFeeBps: 2000, stripeCustomerId: 'cus_1' })

    const [cancel] = planEvent({ type: 'customer.subscription.updated', data: { object: { ...sub, cancel_at_period_end: true } } })
    expect(cancel).toMatchObject({ status: 'active', cancelAtPeriodEnd: true }) // access kept until the period ends

    const [ended] = planEvent({ type: 'customer.subscription.deleted', data: { object: { ...sub, status: 'active' } } })
    expect(ended).toMatchObject({ status: 'canceled' })
  })

  it('ignores subscriptions that are not PolAlpha subscriptions', () => {
    expect(planEvent({ type: 'customer.subscription.created', data: { object: { ...sub, metadata: {} } } })[0].kind).toBe('ignore')
  })

  it('records payments, failures and refunds', () => {
    expect(planEvent({ type: 'invoice.paid', data: { object: { id: 'in_1', subscription: 'sub_1', amount_paid: 1999 } } })).toEqual([
      { kind: 'record_payment', stripeSubscriptionId: 'sub_1', stripeInvoiceId: 'in_1', amountCents: 1999, status: 'paid' },
    ])
    // Newer invoice shape: parent.subscription_details.subscription
    const failed = planEvent({ type: 'invoice.payment_failed', data: { object: { id: 'in_2', parent: { subscription_details: { subscription: 'sub_1' } }, amount_due: 1999 } } })
    expect(failed.map((o) => o.kind)).toEqual(['record_payment', 'set_status'])
    expect(failed[1]).toMatchObject({ status: 'past_due' })
    expect(planEvent({ type: 'charge.refunded', data: { object: { invoice: 'in_1', amount: 1999, amount_refunded: 1999 } } })).toEqual([
      { kind: 'refund', stripeInvoiceId: 'in_1', refundedCents: 1999, amountCents: 1999 },
    ])
    expect(planEvent({ type: 'payment_intent.created', data: { object: {} } })[0].kind).toBe('ignore')
  })
})

describe('form encoding', () => {
  it('encodes nested params for the Stripe API', () => {
    expect(formEncode({ mode: 'subscription', line_items: [{ price_data: { unit_amount: 1999 } }], metadata: { a: 'x y' }, skip: null }))
      .toBe('mode=subscription&line_items%5B0%5D%5Bprice_data%5D%5Bunit_amount%5D=1999&metadata%5Ba%5D=x%20y')
  })
})
