// PolAlpha — minimal Stripe REST client for the Edge Functions (Deno).
// The secret key only lives in the function environment (STRIPE_SECRET_KEY),
// never in the browser bundle.
import { formEncode } from './stripe.ts'

// deno-lint-ignore no-explicit-any
type Obj = Record<string, any>

export async function stripe(method: 'GET' | 'POST' | 'DELETE', path: string, params: Obj = {}, idempotencyKey?: string): Promise<Obj> {
  // Read through globalThis so this file also type-checks in the web build (tsc -b).
  const key: string | undefined = (globalThis as Obj).Deno?.env.get('STRIPE_SECRET_KEY')
  if (!key) throw new Error('STRIPE_SECRET_KEY is not configured')
  const body = method === 'GET' ? undefined : formEncode(params)
  const qs = method === 'GET' && Object.keys(params).length ? `?${formEncode(params)}` : ''
  const res = await fetch(`https://api.stripe.com/v1/${path}${qs}`, {
    method,
    headers: {
      authorization: `Bearer ${key}`,
      'content-type': 'application/x-www-form-urlencoded',
      ...(idempotencyKey ? { 'idempotency-key': idempotencyKey } : {}),
    },
    body,
  })
  const json = await res.json()
  if (!res.ok) throw new Error(json?.error?.message ?? `Stripe error ${res.status}`)
  return json
}

export const json = (status: number, body: unknown) =>
  new Response(JSON.stringify(body), { status, headers: { 'content-type': 'application/json' } })
