-- MESITA-7994, with MESITA-7998 (drop step) and MESITA-7995. Three changes on
-- public.place_enrichment_runs and the two functions that open and close a run:
--   1. place_enrichment_run_open loses p_entry_stage, p_actor_user_id and
--      p_meta, and the branch for trigger 'manual' (close the open run as
--      superseded). place_enrichment_run_close loses p_cost_usd, p_charges and
--      p_meta. The one caller, _shared/enrich/enrich-runs.ts, stopped sending
--      them in #7685 and always opens with trigger 'on_reservation_failed'.
--   2. The column actor_user_id goes, with its foreign key to auth.users and
--      its index. No writer ever set it.
--   3. entry_stage defaults to 'first'. The old default, 'research', is refused
--      by the column's own CHECK (first, second, third), so no insert could
--      use it. Every writer names the column: today's inserts are identical.
--
-- What a run records does not change: the removed parameters always arrived
-- as their defaults, so entry_stage stays 'first', meta '{}', and a close
-- keeps cost_usd, cost_charges and meta as they are on the row.
--
-- Proved before the merge (read-only, 2026-12-26):
--   * deployed code: 338 Edge Functions listed, 338 downloaded, 338 scanned
--     (56 of them retired). One calls the two functions,
--     agent-booker-outcome-report; its enrich-runs.ts is byte-identical to
--     main with #7685. None sends a removed parameter.
--   * production catalog: no other function body, view, policy, trigger,
--     column default, cron job or pg_depend row names the two functions; the
--     column has two dependents, its foreign key and its index.
--   * 5 rows, 0 with an actor_user_id, all with entry_stage 'first'.
--
-- Account deletion (_shared/consumers/delete-history-free.ts) listed the
-- column in KEPT, the map of foreign keys it leaves alone. No deletion step
-- read or wrote it, so closing an account does the same as before.
--
-- Data: a run that holds an actor_user_id is copied to
-- internal.place_enrichment_runs_actor_user_id_7994_backup first (0 rows on
-- production). The table is kept, with RLS on, no client grant, no foreign key.
--
-- Lock: catalog-only changes on a 5-row table. Dropping the foreign key also
-- takes a brief ACCESS EXCLUSIVE lock on auth.users, so lock_timeout is 3s:
-- behind a long transaction this fails whole instead of queueing sign-ins.
--
-- One transaction: two overloads never coexist (a call that names only the
-- shared arguments would be ambiguous), and no call lands in between. A new
-- function gets EXECUTE for public by default, so the revokes are inside it.
-- Idempotent.
--
-- Rollback: a follow-up migration, in one transaction, runs what follows. Calls
-- that send only the shared arguments work against both shapes, so no Edge
-- Function needs a revert; the two list lines (delete-history-free.ts,
-- consumer_fk_classification.test.sql) come back with the foreign key.
--
--   drop function if exists public.place_enrichment_run_open(uuid, text, text, jsonb, integer);
--   drop function if exists public.place_enrichment_run_close(uuid, text, text, text);
--
--   alter table public.place_enrichment_runs
--     add column if not exists actor_user_id uuid
--       constraint place_enrichment_runs_actor_user_id_fkey
--       references auth.users(id) on delete set null;
--   create index if not exists place_enrichment_runs_actor_user_id_idx
--     on public.place_enrichment_runs using btree (actor_user_id);
--   update public.place_enrichment_runs r set actor_user_id = b.actor_user_id
--     from internal.place_enrichment_runs_actor_user_id_7994_backup b
--     join auth.users u on u.id = b.actor_user_id
--    where b.run_id = r.id;
--
--   alter table public.place_enrichment_runs alter column entry_stage set default 'research';
--   comment on column public.place_enrichment_runs.entry_stage is
--     'Where the run entered the pipeline. A run entering at analysis/contents REUSES the stored gather, so its cost_usd must never inherit that gather''s spend.';
--
--   CREATE OR REPLACE FUNCTION public.place_enrichment_run_open(p_place_id uuid, p_trigger text, p_seeded_by text, p_subprocesses jsonb DEFAULT NULL::jsonb, p_entry_stage text DEFAULT 'first'::text, p_cooldown_hours integer DEFAULT 0, p_actor_user_id uuid DEFAULT NULL::uuid, p_meta jsonb DEFAULT '{}'::jsonb)
--    RETURNS TABLE(run_id uuid, blocked text, retry_after timestamp with time zone)
--    LANGUAGE plpgsql
--    SECURITY DEFINER
--    SET search_path TO 'pg_catalog', 'public', 'pg_temp'
--   AS $function$
--   declare
--     v_open_id uuid;
--     v_last    timestamptz;
--     v_new     uuid;
--   begin
--     perform pg_advisory_xact_lock(1185, hashtext(p_place_id::text));
--
--     select id into v_open_id
--       from public.place_enrichment_runs
--      where place_id = p_place_id and ended_at is null
--      limit 1;
--
--     if v_open_id is not null then
--       if p_trigger <> 'manual' then
--         return query select null::uuid, 'already_open'::text, null::timestamptz;
--         return;
--       end if;
--       update public.place_enrichment_runs
--          set ended_at = now(),
--              outcome = 'superseded',
--              end_reason = 'superseded by a manual re-enrich'
--        where id = v_open_id and ended_at is null;
--     end if;
--
--     if p_cooldown_hours > 0 then
--       select max(started_at) into v_last
--         from public.place_enrichment_runs
--        where place_id = p_place_id and trigger_key = p_trigger;
--       if v_last is not null and v_last > now() - make_interval(hours => p_cooldown_hours) then
--         return query select null::uuid, 'cooldown'::text,
--                             v_last + make_interval(hours => p_cooldown_hours);
--         return;
--       end if;
--     end if;
--
--     insert into public.place_enrichment_runs
--       (place_id, trigger_key, seeded_by, actor_user_id, subprocesses, entry_stage, meta)
--     values
--       (p_place_id, p_trigger, p_seeded_by, p_actor_user_id, p_subprocesses,
--        coalesce(p_entry_stage, 'first'), coalesce(p_meta, '{}'::jsonb))
--     returning id into v_new;
--
--     return query select v_new, null::text, null::timestamptz;
--   end;
--   $function$;
--
--   CREATE OR REPLACE FUNCTION public.place_enrichment_run_close(p_run_id uuid, p_outcome text, p_reason text DEFAULT NULL::text, p_stage text DEFAULT NULL::text, p_cost_usd numeric DEFAULT NULL::numeric, p_charges jsonb DEFAULT NULL::jsonb, p_meta jsonb DEFAULT NULL::jsonb)
--    RETURNS boolean
--    LANGUAGE plpgsql
--    SECURITY DEFINER
--    SET search_path TO 'pg_catalog', 'public', 'pg_temp'
--   AS $function$
--   declare v_n integer;
--   begin
--     if p_run_id is null then return false; end if;
--     update public.place_enrichment_runs r
--        set ended_at      = now(),
--            outcome       = p_outcome,
--            end_reason    = coalesce(left(p_reason, 500), r.end_reason),
--            stage_reached = coalesce(p_stage, r.stage_reached),
--            cost_usd      = coalesce(p_cost_usd, r.cost_usd),
--            cost_charges  = coalesce(p_charges, r.cost_charges),
--            meta          = r.meta || coalesce(p_meta, '{}'::jsonb)
--      where r.id = p_run_id and r.ended_at is null;
--     get diagnostics v_n = row_count;
--     return v_n > 0;
--   end;
--   $function$;
--
--   revoke all on function public.place_enrichment_run_open(uuid, text, text, jsonb, text, integer, uuid, jsonb) from public, anon, authenticated;
--   revoke all on function public.place_enrichment_run_close(uuid, text, text, text, numeric, jsonb, jsonb) from public, anon, authenticated;
--   grant execute on function public.place_enrichment_run_open(uuid, text, text, jsonb, text, integer, uuid, jsonb) to service_role;
--   grant execute on function public.place_enrichment_run_close(uuid, text, text, text, numeric, jsonb, jsonb) to service_role;
--   comment on function public.place_enrichment_run_open(uuid, text, text, jsonb, text, integer, uuid, jsonb) is
--     'Opens a run, enforcing one-open-per-place and the caller-supplied cooldown atomically. Returns blocked=''cooldown''|''already_open'' instead of raising. MESITA-1185.';
--   comment on function public.place_enrichment_run_close(uuid, text, text, text, numeric, jsonb, jsonb) is
--     'Closes a run if still open. First writer wins, so every layered closer can fire without coordination. MESITA-1185.';
--   notify pgrst, 'reload schema';

begin;

set local lock_timeout = '3s';

-- 1. The two functions. Old signatures only; the names live on below.
-- contract-drop-ok: #7685
drop function if exists public.place_enrichment_run_open(uuid, text, text, jsonb, text, integer, uuid, jsonb);
-- contract-drop-ok: #7685
drop function if exists public.place_enrichment_run_close(uuid, text, text, text, numeric, jsonb, jsonb);

create or replace function public.place_enrichment_run_open(
  p_place_id uuid,
  p_trigger text,
  p_seeded_by text,
  p_subprocesses jsonb default null,
  p_cooldown_hours integer default 0
)
returns table(run_id uuid, blocked text, retry_after timestamptz)
language plpgsql
security definer
set search_path to 'pg_catalog', 'public', 'pg_temp'
as $function$
declare
  v_last timestamptz;
  v_new  uuid;
begin
  perform pg_advisory_xact_lock(1185, hashtext(p_place_id::text));

  if exists (
    select 1 from public.place_enrichment_runs
     where place_id = p_place_id and ended_at is null
  ) then
    return query select null::uuid, 'already_open'::text, null::timestamptz;
    return;
  end if;

  if p_cooldown_hours > 0 then
    select max(started_at) into v_last
      from public.place_enrichment_runs
     where place_id = p_place_id and trigger_key = p_trigger;
    if v_last is not null and v_last > now() - make_interval(hours => p_cooldown_hours) then
      return query select null::uuid, 'cooldown'::text,
                          v_last + make_interval(hours => p_cooldown_hours);
      return;
    end if;
  end if;

  insert into public.place_enrichment_runs
    (place_id, trigger_key, seeded_by, subprocesses, entry_stage, meta)
  values
    (p_place_id, p_trigger, p_seeded_by, p_subprocesses, 'first', '{}'::jsonb)
  returning id into v_new;

  return query select v_new, null::text, null::timestamptz;
end;
$function$;

create or replace function public.place_enrichment_run_close(
  p_run_id uuid,
  p_outcome text,
  p_reason text default null,
  p_stage text default null
)
returns boolean
language plpgsql
security definer
set search_path to 'pg_catalog', 'public', 'pg_temp'
as $function$
declare v_n integer;
begin
  if p_run_id is null then return false; end if;
  update public.place_enrichment_runs r
     set ended_at      = now(),
         outcome       = p_outcome,
         end_reason    = coalesce(left(p_reason, 500), r.end_reason),
         stage_reached = coalesce(p_stage, r.stage_reached)
   where r.id = p_run_id and r.ended_at is null;
  get diagnostics v_n = row_count;
  return v_n > 0;
end;
$function$;

alter function public.place_enrichment_run_open(uuid, text, text, jsonb, integer) owner to postgres;
alter function public.place_enrichment_run_close(uuid, text, text, text) owner to postgres;
revoke all on function public.place_enrichment_run_open(uuid, text, text, jsonb, integer) from public, anon, authenticated;
revoke all on function public.place_enrichment_run_close(uuid, text, text, text) from public, anon, authenticated;
grant execute on function public.place_enrichment_run_open(uuid, text, text, jsonb, integer) to service_role;
grant execute on function public.place_enrichment_run_close(uuid, text, text, text) to service_role;

comment on function public.place_enrichment_run_open(uuid, text, text, jsonb, integer) is
  'Opens a run, enforcing one-open-per-place and the caller-supplied cooldown atomically. Returns blocked=''cooldown''|''already_open'' instead of raising. MESITA-1185.';
comment on function public.place_enrichment_run_close(uuid, text, text, text) is
  'Closes a run if still open. First writer wins, so every layered closer can fire without coordination. MESITA-1185.';

-- 2. The column, its foreign key and its index, after the copy.
create table if not exists internal.place_enrichment_runs_actor_user_id_7994_backup (
  run_id        uuid primary key,
  actor_user_id uuid not null,
  backed_up_at  timestamptz not null default now()
);

alter table internal.place_enrichment_runs_actor_user_id_7994_backup enable row level security;

revoke all on table internal.place_enrichment_runs_actor_user_id_7994_backup from public, anon, authenticated;

comment on table internal.place_enrichment_runs_actor_user_id_7994_backup is
  'MESITA-7994: the enrichment runs that held an actor_user_id, copied by primary key before the column was dropped. Empty on production (no run held one). Kept for a rollback; nothing reads it.';

do $$
begin
  if exists (
    select 1 from pg_attribute
     where attrelid = 'public.place_enrichment_runs'::regclass
       and attname = 'actor_user_id' and not attisdropped
  ) then
    execute $copy$
      insert into internal.place_enrichment_runs_actor_user_id_7994_backup (run_id, actor_user_id)
      select id, actor_user_id from public.place_enrichment_runs
       where actor_user_id is not null
      on conflict (run_id) do nothing
    $copy$;
  end if;
end;
$$;

-- contract-drop-ok: #7685
alter table public.place_enrichment_runs drop column if exists actor_user_id;

-- 3. A default the CHECK accepts (MESITA-7995).
alter table public.place_enrichment_runs alter column entry_stage set default 'first';

comment on column public.place_enrichment_runs.entry_stage is
  'The stage the run entered at: first, second or third. Every writer names it, and today every run enters at first.';

notify pgrst, 'reload schema';

commit;
