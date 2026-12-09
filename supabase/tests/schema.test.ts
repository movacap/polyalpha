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
    await expect(publish(ALICE, aliceProfile, `, '7d', 'simple', '{}'::jsonb, true, null, 'app', 's1'`)).rejects.toThrow(/only used in Pro/)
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
    const id = (await publish(BOB, bobProfile)).rows[0].id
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
    await expect(as(null, 'service_role', `insert into payouts (trader_id, period, gross_cents, trader_cents, platform_cents) values ($1, '2026-12-01', 10000, 7000, 3000)`, [bobProfile])).rejects.toThrow(/split_80_20/)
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
