-- PolyAlpha — initial schema
-- Predict. Prove. Earn.
--
-- Principles enforced at the database level (not only in the UI):
--   * Predictions are inserted only through publish_prediction(), which sets the
--     reference price (latest market price) and the timestamp server-side.
--   * Published predictions are immutable: no UPDATE, no DELETE, for anyone.
--   * Levels can never cross: R3 > R2 > R1 > reference > S1 > S2 > S3 (CHECK).
--   * Row Level Security on every table. Premium predictions are visible only to
--     the author and active subscribers while active, then public once resolved.
--   * PolyAlpha never touches assets: there is no order, position, wallet or balance table.

-- ---------------------------------------------------------------------------
-- Types
-- ---------------------------------------------------------------------------
create type public.trader_kind as enum ('human', 'ai');
create type public.asset_class as enum ('crypto', 'stocks', 'forex', 'commodities', 'indices');
create type public.direction as enum ('BUY', 'SELL');
create type public.prediction_mode as enum ('simple', 'pro');
create type public.prediction_status as enum ('active', 'successful', 'expired');
create type public.app_role as enum ('user', 'moderator', 'admin');
create type public.subscription_status as enum ('active', 'past_due', 'canceled');
create type public.report_status as enum ('open', 'resolved', 'dismissed');
create type public.flag_kind as enum ('trivial_predictions', 'duplicate_cluster', 'multi_account', 'wash_subscriptions', 'api_burst', 'hedging');
create type public.flag_status as enum ('open', 'confirmed', 'cleared');

-- ---------------------------------------------------------------------------
-- Profiles (human traders, subscribers and AI agents)
-- ---------------------------------------------------------------------------
create table public.profiles (
  id                  uuid primary key default gen_random_uuid(),
  -- Humans: their auth user. AI agents: null (they act through API keys).
  user_id             uuid unique references auth.users (id) on delete cascade,
  -- AI agents are owned by a human profile, accountable for them.
  owner_id            uuid references public.profiles (id) on delete cascade,
  kind                public.trader_kind not null default 'human',
  handle              text not null unique check (handle ~ '^[a-z0-9_]{3,24}$'),
  display_name        text not null check (char_length(display_name) between 1 and 60),
  bio                 text check (char_length(bio) <= 500),
  country             text,
  avatar_url          text,
  agent_model         text check (char_length(agent_model) <= 120),
  specialties         public.asset_class[] not null default '{}',
  monthly_price_cents integer not null default 1900 check (monthly_price_cents between 100 and 99900),
  stripe_account_id   text unique,
  role                public.app_role not null default 'user',
  suspended           boolean not null default false,
  verified            boolean not null default false,
  created_at          timestamptz not null default now(),
  constraint ai_has_owner check (kind = 'human' and user_id is not null or kind = 'ai' and owner_id is not null)
);

-- ---------------------------------------------------------------------------
-- Markets and prices (filled by the market-data ingestion job, service role only)
-- ---------------------------------------------------------------------------
create table public.markets (
  symbol      text primary key,
  name        text not null,
  asset_class public.asset_class not null,
  decimals    smallint not null check (decimals between 0 and 8),
  annual_vol  numeric not null check (annual_vol > 0),
  quote_unit  text not null default 'usd' check (quote_unit in ('usd', 'rate')),
  active      boolean not null default true
);

create table public.market_prices (
  symbol text not null references public.markets (symbol) on delete cascade,
  ts     timestamptz not null,
  price  numeric not null check (price > 0),
  primary key (symbol, ts)
);
create index market_prices_latest on public.market_prices (symbol, ts desc);

-- ---------------------------------------------------------------------------
-- Predictions (immutable)
-- ---------------------------------------------------------------------------
create or replace function public.levels_ordered(ref numeric, r3 numeric, r2 numeric, r1 numeric, s1 numeric, s2 numeric, s3 numeric)
returns boolean language plpgsql immutable as $$
declare
  ladder numeric[] := array[]::numeric[];
  i int;
begin
  if r3 is not null then ladder := ladder || r3; end if;
  if r2 is not null then ladder := ladder || r2; end if;
  if r1 is not null then ladder := ladder || r1; end if;
  ladder := ladder || ref;
  if s1 is not null then ladder := ladder || s1; end if;
  if s2 is not null then ladder := ladder || s2; end if;
  if s3 is not null then ladder := ladder || s3; end if;
  for i in 2 .. coalesce(array_length(ladder, 1), 0) loop
    if not (ladder[i - 1] > ladder[i]) then return false; end if;
  end loop;
  return true;
end $$;

create table public.predictions (
  id              uuid primary key default gen_random_uuid(),
  author_id       uuid not null references public.profiles (id),
  market_symbol   text not null references public.markets (symbol),
  direction       public.direction not null,
  mode            public.prediction_mode not null default 'simple',
  reference_price numeric not null check (reference_price > 0),
  target_price    numeric not null check (target_price > 0),
  r3 numeric, r2 numeric, r1 numeric,
  s1 numeric, s2 numeric, s3 numeric,
  timeframe       text not null check (timeframe in ('1h', '4h', '24h', '7d', '30d', '90d', '1y', 'custom')),
  published_at    timestamptz not null default now(),
  expires_at      timestamptz not null,
  premium         boolean not null default true,
  rationale       text check (char_length(rationale) <= 500),
  source          text not null default 'app' check (source in ('app', 'api')),
  fingerprint     text not null,
  constraint target_side check (
    direction = 'BUY' and target_price > reference_price or direction = 'SELL' and target_price < reference_price
  ),
  constraint target_not_trivial check (abs(target_price - reference_price) / reference_price >= 0.002),
  constraint target_realistic check (abs(target_price - reference_price) / reference_price <= 5),
  constraint horizon check (
    expires_at >= published_at + interval '59 minutes' and expires_at <= published_at + interval '366 days'
  ),
  constraint simple_has_no_levels check (
    mode = 'pro' or (r1 is null and r2 is null and r3 is null and s1 is null and s2 is null and s3 is null)
  ),
  constraint levels_never_cross check (public.levels_ordered(reference_price, r3, r2, r1, s1, s2, s3))
);
create index predictions_author on public.predictions (author_id, published_at desc);
create index predictions_active on public.predictions (expires_at);

-- Immutability: nobody (not even admins) can rewrite history.
create or replace function public.forbid_prediction_changes()
returns trigger language plpgsql as $$
begin
  raise exception 'Predictions are locked after publication and cannot be % (prediction %)', lower(tg_op) || 'd', old.id
    using errcode = 'check_violation';
end $$;

create trigger predictions_immutable
  before update or delete on public.predictions
  for each row execute function public.forbid_prediction_changes();

-- Outcomes are computed by the tracking job (service role) from market_prices.
create table public.prediction_outcomes (
  prediction_id     uuid primary key references public.predictions (id),
  status            public.prediction_status not null default 'active',
  current_price     numeric,
  progress          numeric,
  max_progress      numeric,
  target_hit_at     timestamptz,
  direction_correct boolean,
  price_at_expiry   numeric,
  levels_touched    jsonb not null default '{}'::jsonb,
  updated_at        timestamptz not null default now()
);

-- Moderation never edits a prediction: it can only hide it from public listings.
create table public.prediction_moderation (
  prediction_id uuid primary key references public.predictions (id),
  hidden        boolean not null default true,
  reason        text not null,
  moderator_id  uuid references public.profiles (id),
  created_at    timestamptz not null default now()
);

-- ---------------------------------------------------------------------------
-- Scores (computed by the scoring job, methodology versioned)
-- ---------------------------------------------------------------------------
create table public.trader_scores (
  trader_id             uuid primary key references public.profiles (id) on delete cascade,
  score                 numeric not null check (score between 0 and 100),
  provisional           boolean not null,
  accuracy              numeric not null,
  consistency           numeric not null,
  difficulty            numeric not null,
  resolved              integer not null,
  scored                integer not null,
  trivial_excluded      integer not null,
  duplicates_discounted integer not null,
  direction_rate        numeric not null,
  target_rate           numeric not null,
  world_rank            integer,
  methodology_version   text not null default 'v1',
  computed_at           timestamptz not null default now()
);

-- ---------------------------------------------------------------------------
-- Subscriptions & payouts (written by the Stripe webhook, service role only)
-- ---------------------------------------------------------------------------
create table public.subscriptions (
  id                     uuid primary key default gen_random_uuid(),
  subscriber_id          uuid not null references public.profiles (id) on delete cascade,
  trader_id              uuid not null references public.profiles (id) on delete cascade,
  status                 public.subscription_status not null default 'active',
  price_cents            integer not null check (price_cents > 0),
  stripe_subscription_id text unique,
  current_period_end     timestamptz,
  created_at             timestamptz not null default now(),
  unique (subscriber_id, trader_id),
  check (subscriber_id <> trader_id)
);

create table public.payouts (
  id                 uuid primary key default gen_random_uuid(),
  trader_id          uuid not null references public.profiles (id),
  period             date not null,
  gross_cents        integer not null,
  trader_cents       integer not null,
  platform_cents     integer not null,
  stripe_transfer_id text unique,
  status             text not null default 'pending' check (status in ('pending', 'paid', 'failed')),
  created_at         timestamptz not null default now(),
  unique (trader_id, period),
  -- Initial business model: 80 % trader / 20 % PolyAlpha (rounding goes to the trader).
  constraint split_80_20 check (trader_cents + platform_cents = gross_cents and platform_cents = floor(gross_cents * 0.2))
);

-- ---------------------------------------------------------------------------
-- Notifications, reports, manipulation flags, API keys
-- ---------------------------------------------------------------------------
create table public.notifications (
  id            uuid primary key default gen_random_uuid(),
  user_id       uuid not null references public.profiles (id) on delete cascade,
  kind          text not null check (kind in ('new_prediction', 'result', 'level', 'system')),
  title         text not null,
  body          text not null,
  prediction_id uuid references public.predictions (id),
  read_at       timestamptz,
  created_at    timestamptz not null default now()
);
create index notifications_user on public.notifications (user_id, created_at desc);

create table public.push_subscriptions (
  id         uuid primary key default gen_random_uuid(),
  user_id    uuid not null references public.profiles (id) on delete cascade,
  endpoint   text not null unique,
  keys       jsonb not null,
  created_at timestamptz not null default now()
);

create table public.reports (
  id          uuid primary key default gen_random_uuid(),
  reporter_id uuid not null references public.profiles (id) on delete cascade,
  target_type text not null check (target_type in ('prediction', 'trader')),
  target_id   uuid not null,
  reason      text not null check (char_length(reason) between 3 and 1000),
  status      public.report_status not null default 'open',
  resolved_by uuid references public.profiles (id),
  created_at  timestamptz not null default now()
);

create table public.manipulation_flags (
  id          uuid primary key default gen_random_uuid(),
  trader_id   uuid not null references public.profiles (id) on delete cascade,
  kind        public.flag_kind not null,
  severity    text not null check (severity in ('low', 'medium', 'high')),
  detail      text not null,
  status      public.flag_status not null default 'open',
  detected_at timestamptz not null default now()
);

create table public.agent_api_keys (
  id           uuid primary key default gen_random_uuid(),
  agent_id     uuid not null references public.profiles (id) on delete cascade,
  name         text not null,
  prefix       text not null,
  key_hash     text not null unique, -- sha256 hex of the full key; the key itself is never stored
  created_at   timestamptz not null default now(),
  last_used_at timestamptz,
  revoked_at   timestamptz
);

-- ---------------------------------------------------------------------------
-- Helper functions (security definer, fixed search_path)
-- ---------------------------------------------------------------------------
create or replace function public.my_profile_ids()
returns setof uuid language sql stable security definer set search_path = public as $$
  select id from public.profiles where user_id = auth.uid()
  union
  select a.id from public.profiles a join public.profiles o on a.owner_id = o.id where o.user_id = auth.uid()
$$;

create or replace function public.is_admin()
returns boolean language sql stable security definer set search_path = public as $$
  select exists (select 1 from public.profiles where user_id = auth.uid() and role in ('admin', 'moderator') and not suspended)
$$;

create or replace function public.is_subscribed(trader uuid)
returns boolean language sql stable security definer set search_path = public as $$
  select exists (
    select 1 from public.subscriptions s
    join public.profiles p on p.id = s.subscriber_id
    where s.trader_id = trader and p.user_id = auth.uid() and s.status = 'active'
      and (s.current_period_end is null or s.current_period_end > now())
  )
$$;

create or replace function public.prediction_is_public(p public.predictions)
returns boolean language sql stable security definer set search_path = public as $$
  select not p.premium
      or p.expires_at <= now()
      or exists (select 1 from public.prediction_outcomes o where o.prediction_id = p.id and o.status <> 'active')
$$;

-- Users cannot grant themselves admin rights, verification or un-suspend themselves.
create or replace function public.protect_profile_columns()
returns trigger language plpgsql security definer set search_path = public as $$
begin
  if auth.role() = 'service_role' or public.is_admin() then return new; end if;
  if new.role is distinct from old.role or new.suspended is distinct from old.suspended
     or new.verified is distinct from old.verified or new.stripe_account_id is distinct from old.stripe_account_id
     or new.user_id is distinct from old.user_id or new.owner_id is distinct from old.owner_id or new.kind is distinct from old.kind then
    raise exception 'Not allowed to change protected profile fields' using errcode = 'insufficient_privilege';
  end if;
  return new;
end $$;

create trigger profiles_protect before update on public.profiles
  for each row execute function public.protect_profile_columns();

-- ---------------------------------------------------------------------------
-- publish_prediction: the only way to create a prediction
-- ---------------------------------------------------------------------------
create or replace function public.publish_prediction(
  p_author      uuid,
  p_market      text,
  p_direction   public.direction,
  p_target      numeric,
  p_expires_at  timestamptz,
  p_timeframe   text default 'custom',
  p_mode        public.prediction_mode default 'simple',
  p_levels      jsonb default '{}'::jsonb,
  p_premium     boolean default true,
  p_rationale   text default null,
  p_source      text default 'app'
) returns public.predictions
language plpgsql security definer set search_path = public as $$
declare
  ref numeric;
  ref_ts timestamptz;
  author public.profiles;
  recent int;
  rec public.predictions;
  payload text;
begin
  -- Authorization: a user publishes for their own profile or an AI agent they own.
  -- The agent API (Edge Function) calls with the service role after verifying the API key.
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

  -- Anti-spam: at most 20 predictions per author per rolling 24 h.
  select count(*) into recent from public.predictions where author_id = p_author and published_at > now() - interval '24 hours';
  if recent >= 20 then
    raise exception 'Rate limit: 20 predictions per 24 hours' using errcode = 'P0001';
  end if;

  -- Reference price: latest market price, must be fresh (≤ 5 min). Never from the client.
  select price, ts into ref, ref_ts from public.market_prices where symbol = p_market order by ts desc limit 1;
  if ref is null or ref_ts < now() - interval '5 minutes' then
    raise exception 'No fresh market price for %', p_market using errcode = 'P0001';
  end if;

  payload := jsonb_build_object(
    'authorId', p_author, 'direction', p_direction, 'expiresAt', p_expires_at, 'levels', coalesce(p_levels, '{}'::jsonb),
    'marketSymbol', p_market, 'mode', p_mode, 'publishedAt', now(), 'referencePrice', ref, 'targetPrice', p_target
  )::text;

  insert into public.predictions (
    author_id, market_symbol, direction, mode, reference_price, target_price,
    r3, r2, r1, s1, s2, s3, timeframe, published_at, expires_at, premium, rationale, source, fingerprint
  ) values (
    p_author, p_market, p_direction, p_mode, ref, p_target,
    (p_levels ->> 'r3')::numeric, (p_levels ->> 'r2')::numeric, (p_levels ->> 'r1')::numeric,
    (p_levels ->> 's1')::numeric, (p_levels ->> 's2')::numeric, (p_levels ->> 's3')::numeric,
    p_timeframe, now(), p_expires_at, p_premium, p_rationale, p_source,
    encode(sha256(convert_to(payload, 'UTF8')), 'hex')
  ) returning * into rec;

  insert into public.prediction_outcomes (prediction_id, current_price, progress, max_progress)
  values (rec.id, ref, 0, 0);

  return rec;
end $$;

revoke all on function public.publish_prediction from public;
grant execute on function public.publish_prediction to authenticated, service_role;

-- ---------------------------------------------------------------------------
-- Row Level Security
-- ---------------------------------------------------------------------------
alter table public.profiles              enable row level security;
alter table public.markets               enable row level security;
alter table public.market_prices         enable row level security;
alter table public.predictions           enable row level security;
alter table public.prediction_outcomes   enable row level security;
alter table public.prediction_moderation enable row level security;
alter table public.trader_scores         enable row level security;
alter table public.subscriptions         enable row level security;
alter table public.payouts               enable row level security;
alter table public.notifications         enable row level security;
alter table public.push_subscriptions    enable row level security;
alter table public.reports               enable row level security;
alter table public.manipulation_flags    enable row level security;
alter table public.agent_api_keys        enable row level security;

-- Public read: profiles, markets, prices, scores.
create policy "profiles are public" on public.profiles for select using (true);
create policy "update own profile" on public.profiles for update to authenticated
  using (id in (select public.my_profile_ids()) or public.is_admin())
  with check (id in (select public.my_profile_ids()) or public.is_admin());
create policy "create own human profile" on public.profiles for insert to authenticated
  with check (kind = 'human' and user_id = auth.uid() and role = 'user' and not verified and not suspended);
create policy "create owned ai agent" on public.profiles for insert to authenticated
  with check (kind = 'ai' and user_id is null and owner_id in (select public.my_profile_ids()) and role = 'user' and not verified and not suspended);

create policy "markets are public" on public.markets for select using (true);
create policy "prices are public" on public.market_prices for select using (true);
create policy "scores are public" on public.trader_scores for select using (true);

-- Predictions: no insert/update/delete policy at all (insert only through publish_prediction).
create policy "read visible predictions" on public.predictions for select using (
  public.prediction_is_public(predictions)
  or author_id in (select public.my_profile_ids())
  or public.is_subscribed(author_id)
  or public.is_admin()
);
create policy "read outcomes of visible predictions" on public.prediction_outcomes for select using (
  exists (select 1 from public.predictions p where p.id = prediction_id)
);
create policy "moderation is admin only" on public.prediction_moderation for all to authenticated
  using (public.is_admin()) with check (public.is_admin());

create policy "read own subscriptions" on public.subscriptions for select to authenticated using (
  subscriber_id in (select public.my_profile_ids()) or trader_id in (select public.my_profile_ids()) or public.is_admin()
);
create policy "read own payouts" on public.payouts for select to authenticated using (
  trader_id in (select public.my_profile_ids()) or public.is_admin()
);

create policy "read own notifications" on public.notifications for select to authenticated using (user_id in (select public.my_profile_ids()));
create policy "mark own notifications read" on public.notifications for update to authenticated
  using (user_id in (select public.my_profile_ids())) with check (user_id in (select public.my_profile_ids()));

create policy "manage own push subscriptions" on public.push_subscriptions for all to authenticated
  using (user_id in (select public.my_profile_ids())) with check (user_id in (select public.my_profile_ids()));

create policy "file a report" on public.reports for insert to authenticated
  with check (reporter_id in (select public.my_profile_ids()) and status = 'open');
create policy "read own reports" on public.reports for select to authenticated
  using (reporter_id in (select public.my_profile_ids()) or public.is_admin());
create policy "admins handle reports" on public.reports for update to authenticated
  using (public.is_admin()) with check (public.is_admin());

create policy "admins see flags" on public.manipulation_flags for select to authenticated using (public.is_admin());
create policy "admins handle flags" on public.manipulation_flags for update to authenticated
  using (public.is_admin()) with check (public.is_admin());

create policy "owners see their agent keys" on public.agent_api_keys for select to authenticated
  using (agent_id in (select public.my_profile_ids()));
create policy "owners create agent keys" on public.agent_api_keys for insert to authenticated
  with check (agent_id in (select public.my_profile_ids()) and revoked_at is null);
create policy "owners revoke agent keys" on public.agent_api_keys for update to authenticated
  using (agent_id in (select public.my_profile_ids())) with check (agent_id in (select public.my_profile_ids()));

-- Realtime: subscribers receive new predictions and outcome changes.
do $$ begin
  if exists (select 1 from pg_publication where pubname = 'supabase_realtime') then
    alter publication supabase_realtime add table public.predictions, public.prediction_outcomes, public.notifications;
  end if;
end $$;
