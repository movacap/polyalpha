-- =============================================================================
-- PolAlpha · Free follow & optional premium subscriptions
--
-- * Following is free, unlimited and needs no payment information.
-- * A trader is free by default: no price is assigned automatically.
-- * Premium is opt-in: a price >= the admin minimum and a Stripe Connect account.
-- * Only premium traders can publish premium predictions; public is the default.
-- * Premium content stays enforced by RLS (predictions are hidden from
--   non-subscribers while active). prediction_previews exposes only the safe
--   columns needed for a locked preview.
-- * Commission is configurable (platform_settings) and frozen on each
--   subscription and payment so past revenue never changes retroactively.
-- * Stripe webhooks are idempotent (stripe_events) and are the only writer of
--   subscriptions and payments (service role).
-- =============================================================================

-- ---------------------------------------------------------------------------
-- Platform pricing (single row, admin-editable)
-- ---------------------------------------------------------------------------
create table public.platform_settings (
  id                      boolean primary key default true check (id),
  min_price_cents         integer not null default 999 check (min_price_cents between 100 and 99900),
  recommended_price_cents integer not null default 1999 check (recommended_price_cents between 100 and 99900),
  platform_fee_bps        integer not null default 2000 check (platform_fee_bps between 0 and 5000),
  updated_at              timestamptz not null default now(),
  constraint recommended_above_min check (recommended_price_cents >= min_price_cents)
);
insert into public.platform_settings default values;

alter table public.platform_settings enable row level security;
create policy "pricing is public" on public.platform_settings for select using (true);
create policy "admins edit pricing" on public.platform_settings for update to authenticated
  using (public.is_admin()) with check (public.is_admin());

-- ---------------------------------------------------------------------------
-- Profiles: free by default, premium opt-in
-- ---------------------------------------------------------------------------
alter table public.profiles add column premium_enabled boolean not null default false;
alter table public.profiles alter column monthly_price_cents drop default;
alter table public.profiles alter column monthly_price_cents drop not null;
alter table public.profiles drop constraint if exists profiles_monthly_price_cents_check;
alter table public.profiles add constraint monthly_price_range check (monthly_price_cents is null or monthly_price_cents between 100 and 99900);
alter table public.profiles add constraint premium_needs_price check (not premium_enabled or monthly_price_cents is not null);
-- Nobody was charging yet: existing traders start free, without a price.
update public.profiles set monthly_price_cents = null where not premium_enabled;

create or replace function public.enforce_premium_settings()
returns trigger language plpgsql security definer set search_path = public as $$
declare
  min_cents integer;
begin
  if new.premium_enabled and (tg_op = 'INSERT' or not old.premium_enabled or new.monthly_price_cents is distinct from old.monthly_price_cents) then
    select min_price_cents into min_cents from public.platform_settings;
    if new.monthly_price_cents is null or new.monthly_price_cents < min_cents then
      raise exception 'Premium price must be at least % cents per month', min_cents using errcode = 'check_violation';
    end if;
    if new.stripe_account_id is null then
      raise exception 'Connect a Stripe payout account before enabling premium' using errcode = 'check_violation';
    end if;
  end if;
  -- Turning premium off: current subscribers keep access until the end of the paid
  -- period and are not renewed (the stripe-subscription function syncs Stripe).
  if tg_op = 'UPDATE' and old.premium_enabled and not new.premium_enabled then
    update public.subscriptions set cancel_at_period_end = true
    where trader_id = new.id and status = 'active';
  end if;
  return new;
end $$;

-- ---------------------------------------------------------------------------
-- Follows (free)
-- ---------------------------------------------------------------------------
create table public.follows (
  follower_id uuid not null references public.profiles (id) on delete cascade,
  trader_id   uuid not null references public.profiles (id) on delete cascade,
  created_at  timestamptz not null default now(),
  primary key (follower_id, trader_id),
  constraint no_self_follow check (follower_id <> trader_id)
);
create index follows_trader_idx on public.follows (trader_id);

alter table public.follows enable row level security;
create policy "read own follows" on public.follows for select to authenticated using (
  follower_id in (select public.my_profile_ids()) or trader_id in (select public.my_profile_ids()) or public.is_admin()
);
create policy "follow for free" on public.follows for insert to authenticated
  with check (follower_id in (select public.my_profile_ids()));
create policy "unfollow" on public.follows for delete to authenticated
  using (follower_id in (select public.my_profile_ids()));

-- ---------------------------------------------------------------------------
-- Subscriptions lifecycle, payments ledger, webhook idempotency
-- ---------------------------------------------------------------------------
alter table public.subscriptions
  add column cancel_at_period_end boolean not null default false,
  add column canceled_at          timestamptz,
  add column stripe_customer_id   text,
  add column platform_fee_bps     integer not null default 2000 check (platform_fee_bps between 0 and 5000);

-- Created after the column it updates exists.
create trigger profiles_premium before insert or update on public.profiles
  for each row execute function public.enforce_premium_settings();

create table public.subscription_payments (
  id                 uuid primary key default gen_random_uuid(),
  subscription_id    uuid not null references public.subscriptions (id) on delete restrict,
  stripe_invoice_id  text not null unique,
  amount_cents       integer not null check (amount_cents >= 0),
  platform_fee_cents integer not null check (platform_fee_cents >= 0),
  trader_net_cents   integer not null check (trader_net_cents >= 0),
  refunded_cents     integer not null default 0 check (refunded_cents >= 0),
  status             text not null check (status in ('paid', 'failed', 'refunded', 'partially_refunded')),
  created_at         timestamptz not null default now(),
  constraint payment_fee_split check (platform_fee_cents + trader_net_cents = amount_cents),
  constraint refund_not_above_amount check (refunded_cents <= amount_cents)
);
alter table public.subscription_payments enable row level security;
create policy "read own payments" on public.subscription_payments for select to authenticated using (
  exists (
    select 1 from public.subscriptions s
    where s.id = subscription_id
      and (s.subscriber_id in (select public.my_profile_ids()) or s.trader_id in (select public.my_profile_ids()))
  ) or public.is_admin()
);

create table public.stripe_events (
  id           text primary key,
  type         text not null,
  received_at  timestamptz not null default now(),
  processed_at timestamptz
);
alter table public.stripe_events enable row level security;
create policy "admins read stripe events" on public.stripe_events for select to authenticated using (public.is_admin());

-- Payouts: the commission is configurable, so the split is checked against the
-- rate frozen on each payout instead of a hard-coded 20 %.
alter table public.payouts add column platform_fee_bps integer not null default 2000 check (platform_fee_bps between 0 and 5000);
alter table public.payouts drop constraint split_80_20;
alter table public.payouts add constraint payout_fee_split check (
  trader_cents + platform_cents = gross_cents and platform_cents = floor(gross_cents * platform_fee_bps / 10000.0)
);

-- ---------------------------------------------------------------------------
-- Public audience counts and locked previews (safe columns only)
-- ---------------------------------------------------------------------------
-- Owner-rights view on purpose: exposes counts only, never who follows or pays whom.
create view public.trader_audience as
select
  p.id as trader_id,
  p.premium_enabled,
  case when p.premium_enabled then p.monthly_price_cents end as monthly_price_cents,
  (select count(*) from public.follows f where f.trader_id = p.id)::int as followers,
  (select count(*) from public.subscriptions s
    where s.trader_id = p.id and s.status = 'active' and (s.current_period_end is null or s.current_period_end > now()))::int as subscribers
from public.profiles p
where not p.suspended;
grant select on public.trader_audience to anon, authenticated;

-- Owner-rights view on purpose: lists every prediction (premium included, so it can
-- be shown locked) with no direction, target, levels or rationale.
create view public.prediction_previews as
select id, author_id, market_symbol, mode, timeframe, published_at, expires_at, reference_price, premium
from public.predictions;
grant select on public.prediction_previews to anon, authenticated;

-- ---------------------------------------------------------------------------
-- Publishing: public by default; premium only for premium traders
-- ---------------------------------------------------------------------------
alter table public.predictions alter column premium set default false;

drop function if exists public.publish_prediction(uuid, text, public.direction, numeric, timestamptz, text, public.prediction_mode, jsonb, boolean, text, text, text);

create or replace function public.publish_prediction(
  p_author      uuid,
  p_market      text,
  p_direction   public.direction,
  p_target      numeric,
  p_expires_at  timestamptz,
  p_timeframe   text default 'custom',
  p_mode        public.prediction_mode default 'simple',
  p_levels      jsonb default '{}'::jsonb,
  p_premium     boolean default false,
  p_rationale   text default null,
  p_source      text default 'app',
  p_target_level text default null
) returns public.predictions
language plpgsql security definer set search_path = public as $$
declare
  ref numeric;
  ref_ts timestamptz;
  author public.profiles;
  recent int;
  rec public.predictions;
  payload jsonb;
  tgt numeric;
begin
  if auth.role() <> 'service_role' and p_author not in (select public.my_profile_ids()) then
    raise exception 'Not allowed to publish for this profile' using errcode = 'insufficient_privilege';
  end if;
  if p_source = 'api' and auth.role() <> 'service_role' then
    raise exception 'source=api is reserved to the agent API' using errcode = 'insufficient_privilege';
  end if;

  select * into author from public.profiles where id = p_author;
  if not found or author.suspended then
    raise exception 'Author not found or suspended' using errcode = 'insufficient_privilege';
  end if;

  -- Premium visibility needs premium subscriptions enabled. Every prediction,
  -- public or premium, is scored the same way and can never be hidden or deleted.
  if coalesce(p_premium, false) and not author.premium_enabled then
    raise exception 'Premium predictions require premium subscriptions to be enabled' using errcode = 'check_violation';
  end if;

  select count(*) into recent from public.predictions where author_id = p_author and published_at > now() - interval '24 hours';
  if recent >= 20 then
    raise exception 'Rate limit: 20 predictions per 24 hours' using errcode = 'P0001';
  end if;

  select price, ts into ref, ref_ts from public.market_prices where symbol = p_market order by ts desc limit 1;
  if ref is null or ref_ts < now() - interval '5 minutes' then
    raise exception 'No fresh market price for %', p_market using errcode = 'P0001';
  end if;

  if p_mode = 'pro' then
    if p_target_level is null then
      raise exception 'Pro predictions need a target level (R1-R3 for BUY, S1-S3 for SELL)' using errcode = 'check_violation';
    end if;
    tgt := (p_levels ->> p_target_level)::numeric;
    if tgt is null then
      raise exception 'Target level % is not set', upper(p_target_level) using errcode = 'check_violation';
    end if;
  else
    if p_target_level is not null then
      raise exception 'Target levels are only used in Pro mode' using errcode = 'check_violation';
    end if;
    tgt := p_target;
  end if;

  payload := jsonb_build_object(
    'authorId', p_author, 'direction', p_direction, 'expiresAt', p_expires_at, 'levels', coalesce(p_levels, '{}'::jsonb),
    'marketSymbol', p_market, 'mode', p_mode, 'publishedAt', now(), 'referencePrice', ref, 'targetPrice', tgt
  ) || case when p_target_level is null then '{}'::jsonb else jsonb_build_object('targetLevel', p_target_level) end;

  insert into public.predictions (
    author_id, market_symbol, direction, mode, reference_price, target_price,
    r3, r2, r1, s1, s2, s3, target_level, timeframe, published_at, expires_at, premium, rationale, source, fingerprint
  ) values (
    p_author, p_market, p_direction, p_mode, ref, tgt,
    (p_levels ->> 'r3')::numeric, (p_levels ->> 'r2')::numeric, (p_levels ->> 'r1')::numeric,
    (p_levels ->> 's1')::numeric, (p_levels ->> 's2')::numeric, (p_levels ->> 's3')::numeric,
    p_target_level, p_timeframe, now(), p_expires_at, coalesce(p_premium, false), p_rationale, p_source,
    encode(sha256(convert_to(payload::text, 'UTF8')), 'hex')
  ) returning * into rec;

  insert into public.prediction_outcomes (prediction_id, current_price, progress, max_progress)
  values (rec.id, ref, 0, 0);

  return rec;
end $$;

revoke all on function public.publish_prediction from public;
grant execute on function public.publish_prediction to authenticated, service_role;
