-- MESITA-6598 — a run that dies without a stop still counts against views.
--
-- Views retry a failed first Enrich at most once per 6 hours and three times
-- in all, counted from place_enrichment_runs (_shared/places/place-requests.ts).
-- Render writes a run's row only when its commit or stop reaches Supabase with
-- a cost. A task that crashes, runs out of memory or times out never sends
-- one, so place_enrichment_unstick later put the place from 'generating' to
-- 'failed' and left no row: the guard saw no failure, and the next view paid
-- for another run, with no limit.
--
-- Now, for each never-enriched place the sweep puts to 'failed', it also
-- writes one closed 'abandoned' run (seeded_by 'unstick', started now, no
-- cost). A place enriched before goes back to 'ready' and gets no row: views
-- never retry an enriched place's first Enrich. trigger_key is 'manual', the
-- same fallback Render's cost body uses when the trigger is unknown; meta
-- says it was the sweep. Nothing else changes: the same reset, the same
-- bound, the same clock, the same count answered.
--
-- Idempotent (create or replace; grants stay). Rollback: the previous body
-- from 20270126101800 with the search_path set by 20270128200500.

create or replace function public.place_enrichment_unstick(older_than interval default '06:00:00'::interval)
 returns integer
 language plpgsql
 security definer
 set search_path to pg_catalog, pg_temp
as $function$
declare v_n integer;
begin
  with reset as (
    update public.places p
       set content_status = case
             when e.enriched_at is not null then 'ready'::public.content_state
             else 'failed'::public.content_state
           end
      from public.places src
      left join public.place_enrichment e on e.place_id = src.id
     where p.id = src.id
       and p.content_status = 'generating'
       and coalesce(
             (select max(r.started_at) from public.place_enrichment_runs r where r.place_id = p.id),
             p.updated_at
           ) < now() - older_than
    returning p.id, p.content_status
  ), recorded as (
    insert into public.place_enrichment_runs
      (place_id, trigger_key, seeded_by, entry_stage, started_at, ended_at,
       outcome, end_reason, stage_reached, meta)
    select r.id, 'manual', 'unstick', 'first', now(), now(),
           'abandoned', 'No stop arrived; place_enrichment_unstick reset the place to failed',
           'failed', jsonb_build_object('source', 'unstick', 'older_than', older_than::text)
      from reset r
     where r.content_status = 'failed'::public.content_state
    returning 1
  )
  select count(*) into v_n from reset;
  if v_n > 0 then
    raise log 'place_enrichment_unstick: % place(s) left enriching longer than % were reset', v_n, older_than;
  end if;
  return v_n;
end;
$function$;
