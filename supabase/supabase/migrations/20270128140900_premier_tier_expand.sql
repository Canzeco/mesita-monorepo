-- MESITA-6215 step 1 (expand): Premier is called premier in the schema.
--
-- places.boost_tier becomes places.premier_tier, and the two recompute
-- functions become place_premier_recompute / place_premiers_recompute_due.
-- A one-step rename would break the Edge Functions built from the previous
-- main for the minutes between this migration and their redeploy
-- (supabase/CLAUDE.md#contract-drops), so this file only ADDS:
--
--   1. places.premier_tier, backfilled from boost_tier, with the same 0..2
--      check and the same client column grant (consumer-place-get names it).
--   2. A row trigger keeps the two columns equal: a write to either one
--      writes the other, so an old Edge Function or SQL body that still
--      writes boost_tier cannot leave premier_tier behind, nor the reverse.
--   3. place_premier_recompute(uuid) and place_premiers_recompute_due() write
--      and read premier_tier; the old names stay as one-line wrappers.
--   4. Every SQL reader moves to the new names, rebuilt from its live
--      definition (catalog_rank_lanes, premier_add_days, premier_ad_record,
--      premier_refill_check, premier_upgrade_apply and the
--      place_manual_premier row trigger), and the recompute-premier cron job
--      calls place_premiers_recompute_due().
--
-- Step 2 (contract, its own issue) drops boost_tier, the sync trigger and the
-- two wrappers once the Edge Functions that read premier_tier are live.
-- Rollback: drop the trigger, the two new functions and the column after
-- restoring the readers' bodies from the previous migration that defined them.

-- ── 1. The column ──────────────────────────────────────────────────────────
alter table public.places add column if not exists premier_tier smallint not null default 0;

update public.places
   set premier_tier = boost_tier
 where premier_tier is distinct from boost_tier;

alter table public.places drop constraint if exists places_premier_tier_check;
alter table public.places add constraint places_premier_tier_check check (premier_tier between 0 and 2);

comment on column public.places.premier_tier is
  'Premier level: 0 none, 1 Pro, 2 Max. Written only by place_premier_recompute from place_manual_premier (MESITA-6215; was boost_tier).';

grant select (premier_tier) on public.places to anon, authenticated;

-- ── 2. The two columns stay equal until step 2 drops boost_tier ────────────
create or replace function internal.places_premier_tier_sync()
returns trigger
language plpgsql
set search_path = pg_catalog, public, pg_temp
as $function$
begin
  if tg_op = 'INSERT' then
    if new.premier_tier is distinct from 0 then
      new.boost_tier := new.premier_tier;
    else
      new.premier_tier := new.boost_tier;
    end if;
  elsif new.premier_tier is distinct from old.premier_tier then
    new.boost_tier := new.premier_tier;
  elsif new.boost_tier is distinct from old.boost_tier then
    new.premier_tier := new.boost_tier;
  end if;
  return new;
end;
$function$;

revoke all on function internal.places_premier_tier_sync() from public, anon, authenticated;

drop trigger if exists places_premier_tier_sync on public.places;
create trigger places_premier_tier_sync
  before insert or update of boost_tier, premier_tier on public.places
  for each row execute function internal.places_premier_tier_sync();

-- ── 3. The recompute functions under their Premier names ──────────────────
create or replace function public.place_premier_recompute(p_place_id uuid)
returns smallint
language plpgsql
security definer
set search_path = pg_catalog, public, pg_temp
as $function$
declare
  v_tier smallint;
begin
  v_tier := coalesce(public.premier_manual_tier(p_place_id), 0);

  update public.places
     set premier_tier = v_tier
   where id = p_place_id
     and premier_tier is distinct from v_tier;

  return v_tier;
end;
$function$;

create or replace function public.place_premiers_recompute_due()
returns integer
language plpgsql
security definer
set search_path = pg_catalog, public, pg_temp
as $function$
declare
  r record;
  n integer := 0;
begin
  for r in
    select id as place_id from public.places where premier_tier > 0
    union
    select place_id from public.place_manual_premier
     where starts_at > now() - interval '70 minutes'
  loop
    perform public.place_premier_recompute(r.place_id);
    n := n + 1;
  end loop;
  return n;
end;
$function$;

-- The old names, for the Edge Functions built from the previous main.
create or replace function public.place_boost_recompute(p_place_id uuid)
returns smallint
language sql
security definer
set search_path = pg_catalog, public, pg_temp
as $function$ select public.place_premier_recompute(p_place_id) $function$;

create or replace function public.place_boosts_recompute_due()
returns integer
language sql
security definer
set search_path = pg_catalog, public, pg_temp
as $function$ select public.place_premiers_recompute_due() $function$;

do $grants$
declare
  f regprocedure;
begin
  foreach f in array array[
    'public.place_premier_recompute(uuid)'::regprocedure,
    'public.place_premiers_recompute_due()'::regprocedure,
    'public.place_boost_recompute(uuid)'::regprocedure,
    'public.place_boosts_recompute_due()'::regprocedure
  ] loop
    execute format('revoke all on function %s from public, anon, authenticated', f);
    execute format('grant execute on function %s to service_role', f);
  end loop;
end $grants$;

-- ── 4. Every SQL reader reads the new names ───────────────────────────────
-- Each body is rebuilt from its live definition with only the two names
-- swapped, so nothing else in it can drift from what runs today. CREATE OR
-- REPLACE keeps each function's grants.
do $readers$
declare
  f regprocedure;
  v_old text;
  v_new text;
begin
  foreach f in array array[
    'public.catalog_rank_lanes(double precision,double precision,text[],text[],boolean,jsonb)'::regprocedure,
    'public.premier_add_days(uuid,smallint,integer,text,text,text)'::regprocedure,
    'public.premier_ad_record(uuid,text)'::regprocedure,
    'public.premier_refill_check(uuid,smallint,integer,boolean)'::regprocedure,
    'public.premier_upgrade_apply(uuid,text,integer)'::regprocedure,
    'internal.place_manual_premier_recompute()'::regprocedure
  ] loop
    v_old := pg_get_functiondef(f);
    v_new := replace(replace(v_old, 'public.place_boost_recompute(', 'public.place_premier_recompute('),
                     'boost_tier', 'premier_tier');
    if v_new = v_old then
      raise exception 'MESITA-6215: % names neither boost_tier nor place_boost_recompute', f;
    end if;
    execute v_new;
  end loop;
end $readers$;

-- The cron job calls the new name.
do $cron$
begin
  if exists (select 1 from cron.job where jobname = 'recompute-premier') then
    perform cron.alter_job(
      (select jobid from cron.job where jobname = 'recompute-premier'),
      command := 'select public.place_premiers_recompute_due()');
  end if;
end $cron$;

-- ── Post-flight ────────────────────────────────────────────────────────────
do $check$
declare
  v_left text;
begin
  select string_agg(p.oid::regprocedure::text, ', ')
    into v_left
    from pg_proc p
    join pg_namespace n on n.oid = p.pronamespace
   where n.nspname in ('public', 'internal')
     and (p.prosrc ~ '\mboost_tier\M' or p.prosrc ~ '\mplace_boosts?_recompute')
     and p.oid not in ('internal.places_premier_tier_sync()'::regprocedure,
                       'public.place_boost_recompute(uuid)'::regprocedure,
                       'public.place_boosts_recompute_due()'::regprocedure);
  if v_left is not null then
    raise exception 'MESITA-6215: still on the old names: %', v_left;
  end if;
  if exists (select 1 from public.places where premier_tier is distinct from boost_tier) then
    raise exception 'MESITA-6215: premier_tier and boost_tier differ after the backfill';
  end if;
  if exists (select 1 from cron.job where jobname = 'recompute-premier'
               and command !~ 'place_premiers_recompute_due') then
    raise exception 'MESITA-6215: recompute-premier still calls the old name';
  end if;
end $check$;
