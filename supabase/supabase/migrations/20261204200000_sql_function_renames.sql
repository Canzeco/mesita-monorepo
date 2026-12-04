-- MESITA-5454 8a (MESITA-5514): ten SQL functions take prefix-first names
-- (<thing>_<verb>), expand + switch.
--
-- ALTER FUNCTION … RENAME keeps the body, the defaults and the grants
-- (service_role only). The old name stays as a one-line wrapper for the
-- deploy window, while copies of the Edge Functions built from the previous
-- main still call it; the next sub-issue drops the wrappers.
-- SQL callers and the four cron.job commands move to the new names here.

-- contract-drop-ok: unused the name stays: apply_place_request is recreated below as a wrapper
alter function public.apply_place_request(uuid, uuid) rename to place_request_apply;
-- contract-drop-ok: unused the name stays: bump_reservation_call_counter is recreated below as a wrapper
alter function public.bump_reservation_call_counter(uuid, date) rename to reservation_call_counter_bump;
-- contract-drop-ok: unused the name stays: open_place_enrichment_run is recreated below as a wrapper
alter function public.open_place_enrichment_run(uuid, text, text, jsonb, text, integer, uuid, jsonb) rename to place_enrichment_run_open;
-- contract-drop-ok: unused the name stays: close_place_enrichment_run is recreated below as a wrapper
alter function public.close_place_enrichment_run(uuid, text, text, text, numeric, jsonb, jsonb) rename to place_enrichment_run_close;
-- contract-drop-ok: unused the name stays: close_stale_place_enrichment_runs is recreated below as a wrapper
alter function public.close_stale_place_enrichment_runs() rename to place_enrichment_runs_close_stale;
-- contract-drop-ok: unused the name stays: unstick_enriching_places is recreated below as a wrapper
alter function public.unstick_enriching_places(interval) rename to place_enrichment_unstick;
-- contract-drop-ok: unused the name stays: expire_saved_location_names is recreated below as a wrapper
alter function public.expire_saved_location_names() rename to saved_location_names_expire;
-- contract-drop-ok: unused the name stays: recompute_place_boost is recreated below as a wrapper
alter function public.recompute_place_boost(uuid) rename to place_boost_recompute;
-- contract-drop-ok: unused the name stays: recompute_due_place_boosts is recreated below as a wrapper
alter function public.recompute_due_place_boosts() rename to place_boosts_recompute_due;
-- contract-drop-ok: unused the name stays: record_premier_ad is recreated below as a wrapper
alter function public.record_premier_ad(uuid, text) rename to premier_ad_record;

-- SQL bodies that call a renamed function call it by its new name. The
-- bodies are otherwise unchanged (rewritten from the live definition).
do $rewrite$
declare
  f regprocedure;
  def text;
begin
  foreach f in array array[
    'public.premier_add_days(uuid,smallint,integer,text,text,text)'::regprocedure,
    'public.place_manual_premier_recompute()'::regprocedure,
    'public.place_boosts_recompute_due()'::regprocedure,
    'public.bump_reservation_call_counter(uuid)'::regprocedure
  ] loop
    def := pg_get_functiondef(f);
    def := regexp_replace(def, '\mpublic\.recompute_place_boost\(', 'public.place_boost_recompute(', 'g');
    def := regexp_replace(def, '\mpublic\.bump_reservation_call_counter\(pid, d\)', 'public.reservation_call_counter_bump(pid, d)', 'g');
    execute def;
  end loop;
end $rewrite$;

-- The old names, for the deploy window only.
create function public.apply_place_request(p_consumer_id uuid, p_place_id uuid)
returns table(inserted boolean, request_count integer)
language sql security definer set search_path = public
as $$ select * from public.place_request_apply(p_consumer_id, p_place_id) $$;

create function public.bump_reservation_call_counter(pid uuid, local_day date)
returns integer
language sql security definer set search_path = public
as $$ select public.reservation_call_counter_bump(pid, local_day) $$;

create function public.open_place_enrichment_run(
  p_place_id uuid, p_trigger text, p_seeded_by text, p_subprocesses jsonb default null,
  p_entry_stage text default 'first', p_cooldown_hours integer default 0,
  p_actor_user_id uuid default null, p_meta jsonb default '{}'::jsonb)
returns table(run_id uuid, blocked text, retry_after timestamptz)
language sql security definer set search_path = public
as $$ select * from public.place_enrichment_run_open(p_place_id, p_trigger, p_seeded_by, p_subprocesses,
  p_entry_stage, p_cooldown_hours, p_actor_user_id, p_meta) $$;

create function public.close_place_enrichment_run(
  p_run_id uuid, p_outcome text, p_reason text default null, p_stage text default null,
  p_cost_usd numeric default null, p_charges jsonb default null, p_meta jsonb default null)
returns boolean
language sql security definer set search_path = public
as $$ select public.place_enrichment_run_close(p_run_id, p_outcome, p_reason, p_stage, p_cost_usd, p_charges, p_meta) $$;

create function public.close_stale_place_enrichment_runs()
returns integer
language sql security definer set search_path = public
as $$ select public.place_enrichment_runs_close_stale() $$;

create function public.unstick_enriching_places(older_than interval default '06:00:00'::interval)
returns integer
language sql security definer set search_path = public
as $$ select public.place_enrichment_unstick(older_than) $$;

create function public.expire_saved_location_names()
returns integer
language sql security definer set search_path = public
as $$ select public.saved_location_names_expire() $$;

create function public.recompute_place_boost(p_place_id uuid)
returns smallint
language sql security definer set search_path = public
as $$ select public.place_boost_recompute(p_place_id) $$;

create function public.recompute_due_place_boosts()
returns integer
language sql security definer set search_path = public
as $$ select public.place_boosts_recompute_due() $$;

create function public.record_premier_ad(p_place uuid, p_kind text)
returns void
language sql security definer set search_path = public
as $$ select public.premier_ad_record(p_place, p_kind) $$;

do $grants$
declare
  f regprocedure;
begin
  foreach f in array array[
    'public.apply_place_request(uuid,uuid)'::regprocedure,
    'public.bump_reservation_call_counter(uuid,date)'::regprocedure,
    'public.open_place_enrichment_run(uuid,text,text,jsonb,text,integer,uuid,jsonb)'::regprocedure,
    'public.close_place_enrichment_run(uuid,text,text,text,numeric,jsonb,jsonb)'::regprocedure,
    'public.close_stale_place_enrichment_runs()'::regprocedure,
    'public.unstick_enriching_places(interval)'::regprocedure,
    'public.expire_saved_location_names()'::regprocedure,
    'public.recompute_place_boost(uuid)'::regprocedure,
    'public.recompute_due_place_boosts()'::regprocedure,
    'public.record_premier_ad(uuid,text)'::regprocedure
  ] loop
    execute format('revoke all on function %s from public, anon, authenticated', f);
    execute format('grant execute on function %s to service_role', f);
  end loop;
end $grants$;

-- The cron jobs call the new names.
do $cron$
declare
  j record;
begin
  for j in
    select jobid, command from cron.job
     where command ~ '\m(close_stale_place_enrichment_runs|unstick_enriching_places|expire_saved_location_names|recompute_due_place_boosts)\M'
  loop
    perform cron.alter_job(j.jobid, command := regexp_replace(regexp_replace(regexp_replace(regexp_replace(j.command,
      '\mclose_stale_place_enrichment_runs\M', 'place_enrichment_runs_close_stale', 'g'),
      '\munstick_enriching_places\M', 'place_enrichment_unstick', 'g'),
      '\mexpire_saved_location_names\M', 'saved_location_names_expire', 'g'),
      '\mrecompute_due_place_boosts\M', 'place_boosts_recompute_due', 'g'));
  end loop;
end $cron$;
