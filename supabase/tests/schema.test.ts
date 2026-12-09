/**
 * Runs the real migration in an embedded Postgres (PGlite) and checks the
 * server-side guarantees: immutability, level ordering, RLS visibility,
 * server-side reference price and rate limiting.
 */
import { PGlite } from '@electric-sql/pglite'
import { readFileSync, readdirSync } from 'node:fs'
import { join } from 'node:path'
import { beforeAll, describe, expect, it } from 'vitest'

const dir = join(__dirname, '..')
const ALICE = '00000000-0000-0000-0000-00000000000a'
const BOB = '00000000-0000-0000-0000-00000000000b'
const EVE = '00000000-0000-0000-0000-00000000000e'
let db: PGlite
let aliceProfile: string
let bobProfile: string

async function as(user: string | null, role: 'anon' | 'authenticated' | 'service_role', sql: string, params: unknown[] = []) {
  await db.exec(`reset role; select set_config('request.jwt.claim.sub', '${user ?? ''}', false); select set_config('request.jwt.claim.role', '${role}', false); set role ${role};`)
  try {
    return await db.query<Record<string, unknown>>(sql, params)
  } finally {
    await db.exec('reset role;')
  }
}
const inAWeek = () => new Date(Date.now() + 7 * 86400000).toISOString()

beforeAll(async () => {
  db = new PGlite()
  await db.exec(readFileSync(join(dir, 'tests/bootstrap.sql'), 'utf8'))
  const migrations = readdirSync(join(dir, 'migrations')).sort()
  await db.exec(readFileSync(join(dir, 'migrations', migrations[0]), 'utf8'))
  await db.exec(`
    insert into auth.users values ('${ALICE}'), ('${BOB}'), ('${EVE}');
    insert into markets values ('BTC', 'Bitcoin', 'crypto', 2, 0.55, 'usd', true);
    insert into market_prices values ('BTC', now(), 92450);
    insert into profiles (id, user_id, handle, display_name) values ('00000000-0000-0000-0000-0000000000ff', '${EVE}', 'legacy', 'Legacy');
    -- A Pro prediction published before the "target = level" rule, with an independent target.
    insert into predictions (id, author_id, market_symbol, direction, mode, reference_price, target_price, r1, s1, timeframe, expires_at, fingerprint)
    values ('00000000-0000-0000-0000-00000000aaaa', '00000000-0000-0000-0000-0000000000ff', 'BTC', 'BUY', 'pro', 92450, 99000, 95000, 90000, '7d', now() + interval '7 days', 'legacy');
  `)
  for (const f of migrations.slice(1)) await db.exec(readFileSync(join(dir, 'migrations', f), 'utf8'))
  aliceProfile = (await as(ALICE, 'authenticated', `insert into profiles (user_id, handle, display_name) values ($1, 'alice', 'Alice') returning id`, [ALICE])).rows[0].id as string
  bobProfile = (await as(BOB, 'authenticated', `insert into profiles (user_id, handle, display_name) values ($1, 'bob', 'Bob') returning id`, [BOB])).rows[0].id as string
  await db.exec(`update profiles set handle = 'eve', display_name = 'Eve' where user_id = '${EVE}'`)
}, 60000)

const publish = (user: string, author: string, extra = '') =>
  as(user, 'authenticated', `select * from publish_prediction($1, 'BTC', 'SELL', 87827.50, $2${extra})`, [author, inAWeek()])

describe('database guarantees', () => {
  it('publish_prediction sets the reference price and timestamp server-side', async () => {
    const r = await publish(ALICE, aliceProfile)
    expect(Number(r.rows[0].reference_price)).toBe(92450)
    expect(r.rows[0].fingerprint).toMatch(/^[0-9a-f]{64}$/)
  })

  it('users cannot insert predictions directly (no RLS insert policy)', async () => {
    await expect(as(ALICE, 'authenticated', `insert into predictions (author_id, market_symbol, direction, reference_price, target_price, timeframe, expires_at, fingerprint) values ($1, 'BTC', 'BUY', 1, 2, '7d', now() + interval '7 days', 'x')`, [aliceProfile])).rejects.toThrow(/row-level security/)
  })

  it('cannot publish for someone else', async () => {
    await expect(publish(EVE, aliceProfile)).rejects.toThrow(/Not allowed/)
  })

  it('published predictions are immutable, even for the service role', async () => {
    const id = (await publish(ALICE, aliceProfile)).rows[0].id
    await expect(as(null, 'service_role', `update predictions set target_price = 80000 where id = $1`, [id])).rejects.toThrow(/locked/)
    await expect(as(null, 'service_role', `delete from predictions where id = $1`, [id])).rejects.toThrow(/locked/)
  })

  it('rejects crossing levels and wrong-side targets', async () => {
    await expect(publish(ALICE, aliceProfile, `, '7d', 'pro', '{"r1": 96000, "r2": 95000, "s1": 88000}'::jsonb, p_target_level => 's1'`)).rejects.toThrow(/levels_never_cross/)
    await expect(publish(ALICE, aliceProfile, `, '7d', 'pro', '{"s2": 93000, "s1": 90000}'::jsonb, p_target_level => 's1'`)).rejects.toThrow(/levels_never_cross/)
    await expect(as(ALICE, 'authenticated', `select publish_prediction($1, 'BTC', 'BUY', 80000, $2)`, [aliceProfile, inAWeek()])).rejects.toThrow(/target_side/)
    const ok = await publish(ALICE, aliceProfile, `, '7d', 'pro', '{"r2": 97000, "r1": 95000, "s1": 90000}'::jsonb, p_target_level => 's1'`)
    expect(Number(ok.rows[0].r1)).toBe(95000)
  })

  it('Pro: the target is the selected level, never a 7th price', async () => {
    const r = await publish(ALICE, aliceProfile, `, '7d', 'pro', '{"r1": 95000, "s1": 90000, "s2": 88000}'::jsonb, p_target_level => 's2'`)
    expect(r.rows[0].target_level).toBe('s2')
    expect(Number(r.rows[0].target_price)).toBe(88000) // the 87 827,50 passed as p_target is ignored
    await expect(publish(ALICE, aliceProfile, `, '7d', 'pro', '{"r1": 95000, "s1": 90000}'::jsonb`)).rejects.toThrow(/need a target level/)
    await expect(publish(ALICE, aliceProfile, `, '7d', 'pro', '{"r1": 95000, "s1": 90000}'::jsonb, p_target_level => 'r1'`)).rejects.toThrow(/target_side|pro_target_is_a_level/)
    await expect(publish(ALICE, aliceProfile, `, '7d', 'pro', '{"r1": 95000, "s1": 90000}'::jsonb, p_target_level => 's3'`)).rejects.toThrow(/not set/)
    await expect(publish(ALICE, aliceProfile, `, '7d', 'simple', '{}'::jsonb, false, null, 'app', 's1'`)).rejects.toThrow(/only used in Pro/)
  })

  it('preserves predictions published before the target-level rule', async () => {
    const r = await db.query<{ target_price: string; target_level: string | null }>(`select target_price, target_level from predictions where id = '00000000-0000-0000-0000-00000000aaaa'`)
    expect(Number(r.rows[0].target_price)).toBe(99000)
    expect(r.rows[0].target_level).toBeNull()
  })

  it('rejects levels in simple mode and trivial targets', async () => {
    await expect(publish(ALICE, aliceProfile, `, '7d', 'simple', '{"r1": 95000}'::jsonb`)).rejects.toThrow(/simple_has_no_levels/)
    await expect(as(ALICE, 'authenticated', `select publish_prediction($1, 'BTC', 'SELL', 92400, $2)`, [aliceProfile, inAWeek()])).rejects.toThrow(/target_not_trivial/)
  })

  it('premium predictions are hidden from non-subscribers while active', async () => {
    await as(null, 'service_role', `update profiles set stripe_account_id = 'acct_bob' where id = $1`, [bobProfile])
    await as(BOB, 'authenticated', `update profiles set premium_enabled = true, monthly_price_cents = 1999 where id = $1`, [bobProfile])
    const id = (await publish(BOB, bobProfile, `, '7d', 'simple', '{}'::jsonb, true`)).rows[0].id
    const anon = await as(null, 'anon', `select id from predictions where id = $1`, [id])
    expect(anon.rows).toHaveLength(0)
    const eve = await as(EVE, 'authenticated', `select id from predictions where id = $1`, [id])
    expect(eve.rows).toHaveLength(0)
    const bob = await as(BOB, 'authenticated', `select id from predictions where id = $1`, [id])
    expect(bob.rows).toHaveLength(1)
    const eveProfile = (await as(EVE, 'authenticated', `select id from profiles where handle = 'eve'`)).rows[0].id
    await as(null, 'service_role', `insert into subscriptions (subscriber_id, trader_id, price_cents) values ($1, $2, 1900)`, [eveProfile, bobProfile])
    const eve2 = await as(EVE, 'authenticated', `select id from predictions where id = $1`, [id])
    expect(eve2.rows).toHaveLength(1)
  })

  it('non-premium predictions are public', async () => {
    const id = (await publish(BOB, bobProfile, `, '7d', 'simple', '{}'::jsonb, false`)).rows[0].id
    expect((await as(null, 'anon', `select id from predictions where id = $1`, [id])).rows).toHaveLength(1)
  })

  it('users cannot make themselves admin', async () => {
    await expect(as(ALICE, 'authenticated', `update profiles set role = 'admin' where id = $1`, [aliceProfile])).rejects.toThrow(/protected profile fields/)
    await as(ALICE, 'authenticated', `update profiles set bio = 'hello' where id = $1`, [aliceProfile])
    const r = await as(null, 'anon', `select bio from profiles where id = $1`, [aliceProfile])
    expect(r.rows[0].bio).toBe('hello')
  })

  it('manipulation flags are visible to admins only', async () => {
    await as(null, 'service_role', `insert into manipulation_flags (trader_id, kind, severity, detail) values ($1, 'trivial_predictions', 'high', 'test')`, [bobProfile])
    expect((await as(EVE, 'authenticated', `select * from manipulation_flags`)).rows).toHaveLength(0)
  })

  it('payouts enforce the 80 / 20 split', async () => {
    await expect(as(null, 'service_role', `insert into payouts (trader_id, period, gross_cents, trader_cents, platform_cents) values ($1, '2026-12-01', 10000, 7000, 3000)`, [bobProfile])).rejects.toThrow(/payout_fee_split/)
    await as(null, 'service_role', `insert into payouts (trader_id, period, gross_cents, trader_cents, platform_cents) values ($1, '2026-12-01', 10000, 8000, 2000)`, [bobProfile])
  })

  it('rate-limits to 20 predictions per 24 h', async () => {
    const carol = '00000000-0000-0000-0000-00000000000c'
    await db.exec(`insert into auth.users values ('${carol}')`)
    const pid = (await as(carol, 'authenticated', `insert into profiles (user_id, handle, display_name) values ($1, 'carol', 'Carol') returning id`, [carol])).rows[0].id as string
    for (let i = 0; i < 20; i++) await publish(carol, pid)
    await expect(publish(carol, pid)).rejects.toThrow(/Rate limit/)
  }, 30000)

  it('refuses to publish without a fresh market price', async () => {
    await db.exec(`insert into markets values ('ETH', 'Ethereum', 'crypto', 2, 0.7, 'usd', true); insert into market_prices values ('ETH', now() - interval '1 hour', 3000);`)
    await expect(as(ALICE, 'authenticated', `select publish_prediction($1, 'ETH', 'BUY', 3300, $2)`, [aliceProfile, inAWeek()])).rejects.toThrow(/No fresh market price/)
  })
})

describe('free follow & premium subscriptions', () => {
  it('a new trader is free with no price; pricing defaults are $9.99 min, $19.99 recommended, 20 %', async () => {
    const p = (await as(null, 'anon', `select premium_enabled, monthly_price_cents from profiles where id = $1`, [aliceProfile])).rows[0]
    expect(p).toEqual({ premium_enabled: false, monthly_price_cents: null })
    const s = (await as(null, 'anon', `select min_price_cents, recommended_price_cents, platform_fee_bps from platform_settings`)).rows[0]
    expect(s).toEqual({ min_price_cents: 999, recommended_price_cents: 1999, platform_fee_bps: 2000 })
  })

  it('anyone can follow for free, and unfollow; nobody can follow on behalf of someone else', async () => {
    await as(ALICE, 'authenticated', `insert into follows (follower_id, trader_id) values ($1, $2)`, [aliceProfile, bobProfile])
    await expect(as(EVE, 'authenticated', `insert into follows (follower_id, trader_id) values ($1, $2)`, [aliceProfile, bobProfile])).rejects.toThrow(/row-level security/)
    const aud = (await as(null, 'anon', `select followers from trader_audience where trader_id = $1`, [bobProfile])).rows[0]
    expect(aud.followers).toBe(1)
    // Follower lists are private: anonymous visitors only see counts.
    expect((await as(null, 'anon', `select * from follows`)).rows).toHaveLength(0)
    await as(ALICE, 'authenticated', `delete from follows where follower_id = $1 and trader_id = $2`, [aliceProfile, bobProfile])
    expect((await as(null, 'anon', `select followers from trader_audience where trader_id = $1`, [bobProfile])).rows[0].followers).toBe(0)
  })

  it('premium needs a price above the minimum and a Stripe account', async () => {
    await expect(as(ALICE, 'authenticated', `update profiles set premium_enabled = true, monthly_price_cents = 1999 where id = $1`, [aliceProfile])).rejects.toThrow(/Stripe payout account/)
    await as(null, 'service_role', `update profiles set stripe_account_id = 'acct_alice' where id = $1`, [aliceProfile])
    await expect(as(ALICE, 'authenticated', `update profiles set premium_enabled = true, monthly_price_cents = 500 where id = $1`, [aliceProfile])).rejects.toThrow(/at least 999 cents/)
    await expect(as(ALICE, 'authenticated', `update profiles set premium_enabled = true where id = $1`, [aliceProfile])).rejects.toThrow(/premium_needs_price|at least/)
    await expect(as(ALICE, 'authenticated', `update profiles set stripe_account_id = 'acct_fake' where id = $1`, [aliceProfile])).rejects.toThrow(/protected profile fields/)
  })

  it('only premium traders publish premium predictions; public is the default', async () => {
    const pub = (await publish(EVE, (await as(EVE, 'authenticated', `select id from profiles where handle = 'eve'`)).rows[0].id as string)).rows[0]
    expect(pub.premium).toBe(false)
    await expect(publish(ALICE, aliceProfile, `, '7d', 'simple', '{}'::jsonb, true`)).rejects.toThrow(/require premium subscriptions/)
  })

  it('locked previews expose no direction or target', async () => {
    const cols = (await as(null, 'anon', `select * from prediction_previews where premium limit 1`)).fields.map((f) => f.name)
    expect(cols).not.toContain('direction')
    expect(cols).not.toContain('target_price')
    expect(cols).not.toContain('r1')
    expect((await as(null, 'anon', `select count(*)::int as n from prediction_previews where premium`)).rows[0].n).toBeGreaterThan(0)
  })

  it('only admins change pricing; turning premium off cancels renewals but keeps access', async () => {
    await expect(as(BOB, 'authenticated', `update platform_settings set platform_fee_bps = 0 returning *`).then((r) => r.rows.length)).resolves.toBe(0)
    const eveProfile = (await as(EVE, 'authenticated', `select id from profiles where handle = 'eve'`)).rows[0].id
    await as(BOB, 'authenticated', `update profiles set premium_enabled = false where id = $1`, [bobProfile])
    const sub = (await as(null, 'service_role', `select status, cancel_at_period_end from subscriptions where subscriber_id = $1 and trader_id = $2`, [eveProfile, bobProfile])).rows[0]
    expect(sub).toEqual({ status: 'active', cancel_at_period_end: true })
  })

  it('payments must split exactly between commission and trader; webhook events are unique', async () => {
    const subId = (await as(null, 'service_role', `select id from subscriptions limit 1`)).rows[0].id
    await expect(as(null, 'service_role', `insert into subscription_payments (subscription_id, stripe_invoice_id, amount_cents, platform_fee_cents, trader_net_cents, status) values ($1, 'in_1', 1999, 400, 1500, 'paid')`, [subId])).rejects.toThrow(/payment_fee_split/)
    await as(null, 'service_role', `insert into subscription_payments (subscription_id, stripe_invoice_id, amount_cents, platform_fee_cents, trader_net_cents, status) values ($1, 'in_1', 1999, 400, 1599, 'paid')`, [subId])
    await as(null, 'service_role', `insert into stripe_events (id, type) values ('evt_1', 'invoice.paid')`)
    await expect(as(null, 'service_role', `insert into stripe_events (id, type) values ('evt_1', 'invoice.paid')`)).rejects.toThrow(/duplicate key/)
    expect((await as(ALICE, 'authenticated', `select * from subscription_payments`)).rows).toHaveLength(0)
  })
})

describe('technical level tracking', () => {
  const LEGACY = '00000000-0000-0000-0000-00000000aaaa'
  const cols = `prediction_id, level_key, methodology_version, locked_price, status, distance_z, tolerance, reaction_threshold, break_threshold, confirm_bars, evaluated_through`
  const evalRow = (key: string, price: number, status = 'pending', extra = '', extraVals = '') =>
    `insert into level_evaluations (${cols}${extra}) values ('${LEGACY}', '${key}', 'levels-v1.0', ${price}, '${status}', 0.8, 0.003, 0.02, 0.006, 17, now() + interval '2 hours'${extraVals})`

  it('methodologies are locked and must pass a backtest before activation', async () => {
    await expect(as(null, 'service_role', `update evaluation_methodologies set params = '{}' where version = 'levels-v1.0'`)).rejects.toThrow(/locked/)
    await expect(as(null, 'service_role', `update evaluation_methodologies set status = 'draft' where version = 'levels-v1.0'`)).rejects.toThrow(/cannot go back/)
    await expect(as(null, 'service_role', `insert into evaluation_methodologies (version, kind, params, status, activated_at) values ('levels-v9', 'levels', '{}', 'backtested', now())`)).rejects.toThrow(/backtest_before_use/)
    await expect(as(null, 'service_role', `insert into evaluation_methodologies (version, kind, params, status, backtest, activated_at) values ('levels-v9', 'levels', '{}', 'active', '{"passed":false}', now())`)).rejects.toThrow()
    await as(null, 'service_role', `insert into evaluation_methodologies (version, kind, params) values ('levels-v2-draft', 'levels', '{}')`)
    await expect(as(null, 'service_role', `insert into level_evaluations (${cols}) values ('${LEGACY}', 'r1', 'levels-v2-draft', 95000, 'pending', 0.8, 0.003, 0.02, 0.006, 17, now())`)).rejects.toThrow(/has not passed its backtest/)
  })

  it('only the evaluation job writes evaluations, with the locked published price', async () => {
    await expect(as(ALICE, 'authenticated', evalRow('r1', 95000))).rejects.toThrow(/row-level security/)
    await expect(as(null, 'service_role', evalRow('r1', 95500))).rejects.toThrow(/does not match published level/)
    await expect(as(null, 'service_role', evalRow('r2', 97000))).rejects.toThrow(/does not match published level/)
    await as(null, 'service_role', evalRow('r1', 95000))
    const r = await as(null, 'service_role', `select status from level_evaluations where prediction_id = '${LEGACY}' and level_key = 'r1'`)
    expect(r.rows).toEqual([{ status: 'pending' }])
    // Premium and still active: its level evaluations are as private as the prediction.
    expect((await as(null, 'anon', `select 1 from level_evaluations where prediction_id = '${LEGACY}'`)).rows).toHaveLength(0)
  })

  it('ignores market moves outside the prediction lifetime', async () => {
    await expect(as(null, 'service_role', evalRow('s1', 90000, 'touched', ', touches, first_touch_at', `, 1, now() - interval '1 day'`))).rejects.toThrow(/between publication and expiry/)
    await expect(as(null, 'service_role', evalRow('s1', 90000, 'touched', ', touches, first_touch_at', `, 1, now() + interval '30 days'`))).rejects.toThrow(/between publication and expiry/)
  })

  it('enforces consistent statuses (touching is not validating, untested is never touched)', async () => {
    await expect(as(null, 'service_role', evalRow('s1', 90000, 'validated', ', touches, first_touch_at, finalized_at', `, 1, now() + interval '1 hour', now()`))).rejects.toThrow(/validated_has_reaction/)
    await expect(as(null, 'service_role', evalRow('s1', 90000, 'untested', ', touches, first_touch_at, finalized_at', `, 1, now() + interval '1 hour', now()`))).rejects.toThrow(/untested_never_touched/)
    await expect(as(null, 'service_role', evalRow('s1', 90000, 'broken'))).rejects.toThrow()
  })

  it('a finalized evaluation can never be modified or deleted', async () => {
    await as(null, 'service_role', `update level_evaluations set status = 'validated', touches = 1, first_touch_at = now() + interval '1 hour', reaction_at = now() + interval '2 hours', finalized_at = now() where prediction_id = '${LEGACY}' and level_key = 'r1'`)
    await expect(as(null, 'service_role', `update level_evaluations set status = 'broken', broken_at = now() + interval '3 hours', was_broken = true where prediction_id = '${LEGACY}' and level_key = 'r1'`)).rejects.toThrow(/finalized/)
    await expect(as(null, 'service_role', `update level_evaluations set locked_price = 1 where prediction_id = '${LEGACY}'`)).rejects.toThrow()
    await expect(as(null, 'service_role', `delete from level_evaluations where prediction_id = '${LEGACY}'`)).rejects.toThrow(/cannot be deleted/)
  })

  it('official technical rankings only list official scores of the active methodology', async () => {
    const row = (trader: string, version: string, official: boolean, score: number) =>
      `insert into trader_technical_scores (trader_id, methodology_version, score, official, reaction, precision, difficulty, consistency, coverage, per_level, levels_published, levels_tested, levels_validated, levels_broken, levels_untested, levels_unresolved, eligible_tests)
       values ('${trader}', '${version}', ${score}, ${official}, 0.5, 0.5, 0.5, 0.5, 0.5, '[]', 30, 25, 15, 10, 5, 0, 25)`
    await as(null, 'service_role', row(aliceProfile, 'tech-v1.0', true, 61))
    await as(null, 'service_role', row(bobProfile, 'tech-v1.0', false, 90))
    await expect(as(ALICE, 'authenticated', row(ALICE, 'tech-v1.0', true, 99))).rejects.toThrow()
    const r = await as(null, 'anon', `select trader_id, rank::int as rank from technical_leaderboard`)
    expect(r.rows).toEqual([{ trader_id: aliceProfile, rank: 1 }])
  })
})
