-- PolyAlpha — Pro mode: the target is always one of the six levels.
--
--   * BUY  → target_level ∈ {r1, r2, r3};  SELL → target_level ∈ {s1, s2, s3}
--   * target_price must equal the selected level (no independent 7th price)
--   * Simple mode keeps an independent target and no target_level
--
-- The constraint is added NOT VALID: predictions published before this change keep
-- their original, locked target and scoring data. Every new prediction is checked.

alter table public.predictions
  add column target_level text check (target_level in ('r1', 'r2', 'r3', 's1', 's2', 's3'));

alter table public.predictions
  add constraint pro_target_is_a_level check (
    (mode = 'simple' and target_level is null)
    or (
      mode = 'pro'
      and target_level is not null
      and (direction = 'BUY' and target_level in ('r1', 'r2', 'r3') or direction = 'SELL' and target_level in ('s1', 's2', 's3'))
      and target_price = case target_level
        when 'r1' then r1 when 'r2' then r2 when 'r3' then r3
        when 's1' then s1 when 's2' then s2 when 's3' then s3
      end
    )
  ) not valid;

drop function if exists public.publish_prediction(uuid, text, public.direction, numeric, timestamptz, text, public.prediction_mode, jsonb, boolean, text, text);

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

  -- Pro mode: the target is one of the trader's own levels. Its value is taken from that level, never from a separate price.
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
    p_target_level, p_timeframe, now(), p_expires_at, p_premium, p_rationale, p_source,
    encode(sha256(convert_to(payload::text, 'UTF8')), 'hex')
  ) returning * into rec;

  insert into public.prediction_outcomes (prediction_id, current_price, progress, max_progress)
  values (rec.id, ref, 0, 0);

  return rec;
end $$;

revoke all on function public.publish_prediction from public;
grant execute on function public.publish_prediction to authenticated, service_role;
