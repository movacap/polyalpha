// PolAlpha — Stripe helpers shared by the Edge Functions and the test-suite.
// Pure functions only (no network): signature verification, fee split, status
// mapping and the translation of webhook events into database operations.

export type SubStatus = 'active' | 'past_due' | 'canceled'

/** Commission frozen at checkout, in basis points (2000 = 20 %). Rounding goes to the trader. */
export function feeSplit(amountCents: number, feeBps: number) {
  const platform = Math.floor((amountCents * feeBps) / 10000)
  return { platformFeeCents: platform, traderNetCents: amountCents - platform }
}

/** Stripe subscription status → PolAlpha access status. Only "active" grants premium access. */
export function mapStatus(stripeStatus: string): SubStatus {
  if (stripeStatus === 'active' || stripeStatus === 'trialing') return 'active'
  if (stripeStatus === 'canceled' || stripeStatus === 'incomplete_expired') return 'canceled'
  return 'past_due' // past_due, unpaid, incomplete, paused
}

const hex = (buf: ArrayBuffer) => [...new Uint8Array(buf)].map((b) => b.toString(16).padStart(2, '0')).join('')

function safeEqual(a: string, b: string) {
  if (a.length !== b.length) return false
  let r = 0
  for (let i = 0; i < a.length; i++) r |= a.charCodeAt(i) ^ b.charCodeAt(i)
  return r === 0
}

export async function hmacSha256Hex(secret: string, payload: string) {
  const enc = new TextEncoder()
  const key = await crypto.subtle.importKey('raw', enc.encode(secret), { name: 'HMAC', hash: 'SHA-256' }, false, ['sign'])
  return hex(await crypto.subtle.sign('HMAC', key, enc.encode(payload)))
}

/**
 * Verifies a `Stripe-Signature` header (t=…,v1=…) against the raw body, with a
 * replay tolerance (default 5 minutes), as described in Stripe's webhook docs.
 */
export async function verifyStripeSignature(rawBody: string, header: string | null, secret: string, nowSec = Math.floor(Date.now() / 1000), toleranceSec = 300) {
  if (!header || !secret) return false
  const parts = header.split(',').map((p) => p.trim().split('='))
  const t = Number(parts.find(([k]) => k === 't')?.[1])
  const sigs = parts.filter(([k]) => k === 'v1').map(([, v]) => v)
  if (!Number.isFinite(t) || !sigs.length) return false
  if (Math.abs(nowSec - t) > toleranceSec) return false
  const expected = await hmacSha256Hex(secret, `${t}.${rawBody}`)
  return sigs.some((s) => safeEqual(s, expected))
}

/* ---------------------------------------------------------------- events */

// deno-lint-ignore no-explicit-any
type Obj = Record<string, any>

export type DbOp =
  | {
      kind: 'upsert_subscription'
      stripeSubscriptionId: string
      subscriberId: string
      traderId: string
      status: SubStatus
      priceCents: number
      platformFeeBps: number
      currentPeriodEnd: string | null
      cancelAtPeriodEnd: boolean
      canceledAt: string | null
      stripeCustomerId: string | null
    }
  | { kind: 'record_payment'; stripeSubscriptionId: string; stripeInvoiceId: string; amountCents: number; status: 'paid' | 'failed' }
  | { kind: 'set_status'; stripeSubscriptionId: string; status: SubStatus }
  | { kind: 'refund'; stripeInvoiceId: string; refundedCents: number; amountCents: number }
  | { kind: 'ignore'; reason: string }

const iso = (sec: number | null | undefined) => (sec ? new Date(sec * 1000).toISOString() : null)

/** Subscription id of an invoice, for both the classic and the newer invoice shapes. */
export function invoiceSubscriptionId(inv: Obj): string | null {
  return inv.subscription ?? inv.parent?.subscription_details?.subscription ?? inv.lines?.data?.[0]?.subscription ?? null
}

/** Turns one verified Stripe event into the database operations it requires. */
export function planEvent(event: Obj): DbOp[] {
  const o = event?.data?.object ?? {}
  switch (event?.type) {
    case 'customer.subscription.created':
    case 'customer.subscription.updated':
    case 'customer.subscription.deleted': {
      const md = o.metadata ?? {}
      if (!md.subscriber_id || !md.trader_id) return [{ kind: 'ignore', reason: 'not a PolAlpha subscription (missing metadata)' }]
      const item = o.items?.data?.[0] ?? {}
      return [{
        kind: 'upsert_subscription',
        stripeSubscriptionId: o.id,
        subscriberId: md.subscriber_id,
        traderId: md.trader_id,
        status: event.type === 'customer.subscription.deleted' ? 'canceled' : mapStatus(o.status),
        priceCents: item.price?.unit_amount ?? 0,
        platformFeeBps: Number(md.platform_fee_bps ?? 2000),
        currentPeriodEnd: iso(item.current_period_end ?? o.current_period_end),
        cancelAtPeriodEnd: !!o.cancel_at_period_end,
        canceledAt: iso(o.canceled_at),
        stripeCustomerId: typeof o.customer === 'string' ? o.customer : o.customer?.id ?? null,
      }]
    }
    case 'invoice.paid': {
      const sub = invoiceSubscriptionId(o)
      if (!sub) return [{ kind: 'ignore', reason: 'invoice without subscription' }]
      return [{ kind: 'record_payment', stripeSubscriptionId: sub, stripeInvoiceId: o.id, amountCents: o.amount_paid ?? 0, status: 'paid' }]
    }
    case 'invoice.payment_failed': {
      const sub = invoiceSubscriptionId(o)
      if (!sub) return [{ kind: 'ignore', reason: 'invoice without subscription' }]
      // Access stops right away (only "active" grants premium access); Stripe retries the payment.
      return [
        { kind: 'record_payment', stripeSubscriptionId: sub, stripeInvoiceId: o.id, amountCents: o.amount_due ?? 0, status: 'failed' },
        { kind: 'set_status', stripeSubscriptionId: sub, status: 'past_due' },
      ]
    }
    case 'charge.refunded': {
      const inv = typeof o.invoice === 'string' ? o.invoice : o.invoice?.id
      if (!inv) return [{ kind: 'ignore', reason: 'refund without invoice' }]
      return [{ kind: 'refund', stripeInvoiceId: inv, refundedCents: o.amount_refunded ?? 0, amountCents: o.amount ?? 0 }]
    }
    default:
      return [{ kind: 'ignore', reason: `unhandled event ${event?.type}` }]
  }
}

/** Form-encodes nested params the way the Stripe REST API expects (a[b][0]=c). */
export function formEncode(params: Obj, prefix = ''): string {
  const out: string[] = []
  for (const [k, v] of Object.entries(params)) {
    if (v == null) continue
    const key = prefix ? `${prefix}[${k}]` : k
    if (typeof v === 'object') out.push(formEncode(v, key))
    else out.push(`${encodeURIComponent(key)}=${encodeURIComponent(String(v))}`)
  }
  return out.filter(Boolean).join('&')
}
