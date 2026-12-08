-- MESITA-6420 (MESITA-6215 step 2, contract): Premier's level has one name.
--
-- Step 1 (20270128140900_premier_tier_expand.sql, PR #6253) added
-- places.premier_tier, kept boost_tier equal to it with a row trigger, added
-- place_premier_recompute / place_premiers_recompute_due beside one-line
-- wrappers under the old names, and moved every SQL reader, the
-- recompute-premier cron job and the Edge Functions to the new names. That
-- deploy is live, so this file drops what nothing reads any more:
--
--   1. The sync trigger places_premier_tier_sync and its function.
--   2. The wrappers place_boost_recompute(uuid) and place_boosts_recompute_due().
--   3. The check places_boost_tier_check and the column places.boost_tier.
--
-- The Edge Functions keep the WORD boost_tier as the wire key the apps read:
-- PLACE_DB_COLUMN (_shared/places/place-doc.ts) selects it as
-- boost_tier:premier_tier, so no function reads the column itself.
-- Rollback: forward only; re-add the column from premier_tier if ever needed.

-- ── Pre-flight: nothing but the three objects below still names the old ones
do $preflight$
declare
  v_left text;
begin
  select string_agg(p.oid::regprocedure::text, ', ')
    into v_left
    from pg_proc p
    join pg_namespace n on n.oid = p.pronamespace
   where n.nspname not in ('pg_catalog', 'information_schema')
     and (p.prosrc ~ '\mboost_tier\M' or p.prosrc ~ '\mplace_boosts?_recompute')
     and p.proname <> 'places_premier_tier_sync';
  if v_left is not null then
    raise exception 'MESITA-6420: still on the old names: %', v_left;
  end if;
end $preflight$;

-- ── 1. The sync trigger ────────────────────────────────────────────────────
drop trigger if exists places_premier_tier_sync on public.places;
drop function if exists internal.places_premier_tier_sync();

-- ── 2. The old function names ──────────────────────────────────────────────
drop function if exists public.place_boost_recompute(uuid);
drop function if exists public.place_boosts_recompute_due();

-- ── 3. The column ──────────────────────────────────────────────────────────
alter table public.places drop constraint if exists places_boost_tier_check;
-- contract-drop-ok: #6253
alter table public.places drop column if exists boost_tier;

-- ── Post-flight ────────────────────────────────────────────────────────────
do $check$
declare
  v_left text;
begin
  select string_agg(x, ', ') into v_left from (
    select 'function ' || p.oid::regprocedure::text as x
      from pg_proc p
      join pg_namespace n on n.oid = p.pronamespace
     where n.nspname not in ('pg_catalog', 'information_schema')
       and (p.prosrc ~ '\mboost_tier\M' or p.prosrc ~ '\mplace_boosts?_recompute')
    union all
    select 'view ' || schemaname || '.' || viewname
      from pg_views
     where definition ~ '\mboost_tier\M' or definition ~ '\mplace_boosts?_recompute'
    union all
    select 'matview ' || schemaname || '.' || matviewname
      from pg_matviews
     where definition ~ '\mboost_tier\M' or definition ~ '\mplace_boosts?_recompute'
    union all
    select 'policy ' || polrelid::regclass::text || '.' || polname
      from pg_policy
     where coalesce(pg_get_expr(polqual, polrelid), '') ~ '\mboost_tier\M'
        or coalesce(pg_get_expr(polwithcheck, polrelid), '') ~ '\mboost_tier\M'
    union all
    select 'cron ' || jobname
      from cron.job
     where command ~ '\mboost_tier\M' or command ~ '\mplace_boosts?_recompute'
    union all
    select 'column ' || table_schema || '.' || table_name || '.' || column_name
      from information_schema.columns
     where table_schema = 'public' and table_name = 'places' and column_name = 'boost_tier'
  ) s;
  if v_left is not null then
    raise exception 'MESITA-6420: still names the old Premier names: %', v_left;
  end if;
  if to_regprocedure('public.place_premier_recompute(uuid)') is null
     or to_regprocedure('public.place_premiers_recompute_due()') is null then
    raise exception 'MESITA-6420: the Premier recompute functions are missing';
  end if;
end $check$;
