-- ---------------------------------------------------------------------------
-- Technical level tracking (R1–R3, S1–S3) and the Technical Score.
-- Evaluations are written only by the evaluate-levels job (service role) with
-- the shared engine (supabase/functions/_shared/levelEngine.ts). Methodologies
-- are versioned, locked and backtested before activation.
-- ---------------------------------------------------------------------------

create table public.evaluation_methodologies (
  version      text primary key,
  kind         text not null check (kind in ('levels', 'technical_score')),
  params       jsonb not null,
  status       text not null default 'draft' check (status in ('draft', 'backtested', 'active', 'retired')),
  backtest     jsonb,
  locked_at    timestamptz not null default now(),
  activated_at timestamptz,
  constraint backtest_before_use check (status = 'draft' or backtest is not null),
  constraint active_backtest_passed check (status <> 'active' or coalesce((backtest ->> 'passed')::boolean, false)),
  constraint active_has_date check (status <> 'active' or activated_at is not null)
);
-- At most one active methodology of each kind.
create unique index evaluation_methodologies_one_active on public.evaluation_methodologies (kind) where status = 'active';

-- Parameters are locked forever; status only moves forward.
create or replace function public.lock_methodology()
returns trigger language plpgsql as $$
declare
  rank_old int;
  rank_new int;
begin
  if tg_op = 'DELETE' then
    raise exception 'Methodology % cannot be deleted', old.version using errcode = 'check_violation';
  end if;
  if new.version <> old.version or new.kind <> old.kind or new.params <> old.params or new.locked_at <> old.locked_at then
    raise exception 'Methodology % is locked: publish a new version instead', old.version using errcode = 'check_violation';
  end if;
  if old.backtest is not null and new.backtest is distinct from old.backtest then
    raise exception 'The backtest of methodology % is locked', old.version using errcode = 'check_violation';
  end if;
  rank_old := array_position(array['draft', 'backtested', 'active', 'retired'], old.status);
  rank_new := array_position(array['draft', 'backtested', 'active', 'retired'], new.status);
  if rank_new < rank_old then
    raise exception 'Methodology % cannot go back from % to %', old.version, old.status, new.status using errcode = 'check_violation';
  end if;
  return new;
end $$;

create trigger evaluation_methodologies_locked
  before update or delete on public.evaluation_methodologies
  for each row execute function public.lock_methodology();

create type public.level_status as enum ('pending', 'touched', 'validated', 'broken', 'untested', 'unresolved');

create table public.level_evaluations (
  prediction_id       uuid not null references public.predictions (id),
  level_key           text not null check (level_key in ('r3', 'r2', 'r1', 's1', 's2', 's3')),
  methodology_version text not null references public.evaluation_methodologies (version),
  locked_price        numeric not null check (locked_price > 0),
  status              public.level_status not null default 'pending',
  first_touch_at      timestamptz,
  touches             integer not null default 0 check (touches >= 0),
  reaction_at         timestamptz,
  max_reaction_pct    numeric not null default 0 check (max_reaction_pct >= 0),
  was_broken          boolean not null default false,
  broken_at           timestamptz,
  inconclusive_tests  integer not null default 0 check (inconclusive_tests >= 0),
  ambiguous           boolean not null default false,
  data_gap            boolean not null default false,
  "precision"         numeric check ("precision" between 0 and 1),
  distance_z          numeric not null check (distance_z >= 0),
  tolerance           numeric not null check (tolerance > 0),
  reaction_threshold  numeric not null check (reaction_threshold > 0),
  break_threshold     numeric not null check (break_threshold > 0),
  confirm_bars        integer not null check (confirm_bars > 0),
  evaluated_through   timestamptz not null,
  finalized_at        timestamptz,
  updated_at          timestamptz not null default now(),
  primary key (prediction_id, level_key, methodology_version),
  constraint validated_has_reaction check (status <> 'validated' or reaction_at is not null),
  constraint broken_has_time check (status <> 'broken' or (broken_at is not null and was_broken)),
  constraint touched_has_touch check (status not in ('touched', 'validated', 'broken') or (touches > 0 and first_touch_at is not null)),
  constraint untested_never_touched check (status <> 'untested' or touches = 0),
  constraint final_is_finalized check ((status in ('validated', 'broken', 'untested', 'unresolved')) = (finalized_at is not null))
);
create index level_evaluations_open on public.level_evaluations (methodology_version) where finalized_at is null;

-- Locked price must be the published level; only market moves inside the
-- prediction's lifetime count; finalized evaluations can never change.
create or replace function public.guard_level_evaluation()
returns trigger language plpgsql security definer set search_path = public as $$
declare
  p public.predictions;
  published numeric;
begin
  if tg_op = 'DELETE' then
    raise exception 'Level evaluations cannot be deleted' using errcode = 'check_violation';
  end if;
  if tg_op = 'UPDATE' then
    if old.finalized_at is not null then
      raise exception 'Level % of prediction % is finalized (%) and cannot change', old.level_key, old.prediction_id, old.status using errcode = 'check_violation';
    end if;
    if new.locked_price <> old.locked_price or new.prediction_id <> old.prediction_id or new.level_key <> old.level_key or new.methodology_version <> old.methodology_version then
      raise exception 'The locked level of an evaluation cannot be modified' using errcode = 'check_violation';
    end if;
  end if;
  select * into p from public.predictions where id = new.prediction_id;
  published := case new.level_key when 'r3' then p.r3 when 'r2' then p.r2 when 'r1' then p.r1 when 's1' then p.s1 when 's2' then p.s2 when 's3' then p.s3 end;
  if published is null or published <> new.locked_price then
    raise exception 'Locked price % does not match published level % of prediction %', new.locked_price, new.level_key, new.prediction_id using errcode = 'check_violation';
  end if;
  if new.evaluated_through > p.expires_at
     or new.first_touch_at <= p.published_at or new.first_touch_at > p.expires_at
     or new.reaction_at <= p.published_at or new.reaction_at > p.expires_at
     or new.broken_at <= p.published_at or new.broken_at > p.expires_at then
    raise exception 'Only market moves between publication and expiry can be evaluated' using errcode = 'check_violation';
  end if;
  if (select status from public.evaluation_methodologies where version = new.methodology_version) not in ('backtested', 'active') then
    raise exception 'Methodology % has not passed its backtest', new.methodology_version using errcode = 'check_violation';
  end if;
  new.updated_at := now();
  return new;
end $$;

create trigger level_evaluations_guard
  before insert or update or delete on public.level_evaluations
  for each row execute function public.guard_level_evaluation();

create table public.trader_technical_scores (
  trader_id           uuid not null references public.profiles (id) on delete cascade,
  methodology_version text not null references public.evaluation_methodologies (version),
  score               numeric not null check (score between 0 and 100),
  official            boolean not null,
  support_accuracy    numeric check (support_accuracy between 0 and 1),
  resistance_accuracy numeric check (resistance_accuracy between 0 and 1),
  reaction            numeric not null,
  "precision"         numeric not null,
  difficulty          numeric not null,
  consistency         numeric not null,
  coverage            numeric not null,
  per_level           jsonb not null,
  levels_published    integer not null,
  levels_tested       integer not null,
  levels_validated    integer not null,
  levels_broken       integer not null,
  levels_untested     integer not null,
  levels_unresolved   integer not null,
  eligible_tests      integer not null,
  computed_at         timestamptz not null default now(),
  primary key (trader_id, methodology_version)
);

-- Official technical rankings: only official scores of the ACTIVE (backtested) methodology.
create view public.technical_leaderboard with (security_invoker = true) as
  select s.*, rank() over (order by s.score desc) as rank
  from public.trader_technical_scores s
  join public.evaluation_methodologies m on m.version = s.methodology_version and m.status = 'active'
  where s.official;

alter table public.evaluation_methodologies enable row level security;
alter table public.level_evaluations enable row level security;
alter table public.trader_technical_scores enable row level security;

create policy "methodologies are public" on public.evaluation_methodologies for select using (true);
create policy "technical scores are public" on public.trader_technical_scores for select using (true);
-- Same visibility as the prediction itself (premium levels stay private while active).
create policy "read evaluations of visible predictions" on public.level_evaluations for select using (
  exists (select 1 from public.predictions p where p.id = prediction_id)
);
-- No insert/update/delete policies: only the service-role job writes evaluations and scores.

grant select on public.evaluation_methodologies, public.level_evaluations, public.trader_technical_scores, public.technical_leaderboard to anon, authenticated;

-- Methodologies locked on 2026-12-09, backtested on simulated history (random levels).
insert into public.evaluation_methodologies (version, kind, params, status, backtest, locked_at, activated_at) values
  ('levels-v1.0', 'levels',
   '{"touchTolSigma":0.5,"minTol":0.0005,"maxTol":0.01,"reactionSigma":1.0,"reactionMinTol":3,"breakTol":2,"confirmFraction":0.1,"minConfirmBars":3,"maxConfirmBars":48,"maxGapBars":3}',
   'active', '{"passed":true,"samples":1200,"baselineAccuracy":0.19,"limit":0.5,"data":"simulated hourly history, 6 markets"}',
   '2026-12-09T00:00:00Z', '2026-12-09T00:00:00Z'),
  ('tech-v1.0', 'technical_score',
   '{"trivialZ":0.1,"maxZ":3,"priorK":10,"prior":0.35,"minMonthlySample":3,"officialMinTests":20,"officialMinPredictions":5,"weights":{"support":0.225,"resistance":0.225,"reaction":0.1,"precision":0.1,"difficulty":0.1,"consistency":0.1,"coverage":0.15}}',
   'active', '{"passed":true,"randomScore":20.7,"limit":35,"data":"simulated hourly history, 6 markets"}',
   '2026-12-09T00:00:00Z', '2026-12-09T00:00:00Z');
