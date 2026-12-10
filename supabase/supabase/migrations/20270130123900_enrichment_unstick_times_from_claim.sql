-- MESITA-6599 — the enriching sweep times a stall from the claim, not the last run.
--
-- place_enrichment_unstick timed a stall from the place's newest
-- place_enrichment_runs.started_at. Render writes a run's row only at its end
-- (commit or stop), so a live run has no row: a place whose last row was older
-- than 6 hours that started a new run was put back from 'generating' at the
-- next :41 tick, mid-run. A never-enriched place put to 'failed' that way could
-- then be started again by a view, a second paid run at once.
--
-- Now places.generating_since is the moment the place became 'generating',
-- stamped by the database (internal.places_stamp_generating_since, before
-- insert or update) whichever door claims it: admin Enrich, a view's start, or any later
-- writer. It is null while the place is not generating, and a write that keeps
-- the place generating keeps the stamp. The sweep resets a place whose stamp is
-- older than the bound (places.updated_at only if the stamp is somehow null).
-- Everything else is unchanged: the same ready-or-failed rule, the same
-- abandoned row for a never-enriched place (MESITA-6598), the same count.
--
-- Places generating now are stamped with the later of their newest run start
-- and updated_at: a live run's claim bumped updated_at, so it is not reset.
--
-- Additive. Rollback: the body from 20270130120000; drop the trigger, its
-- function and the column after.

alter table public.places add column if not exists generating_since timestamptz;

comment on column public.places.generating_since is
  'MESITA-6599: when the place became generating (content_status), stamped by places_stamp_generating_since; null when it is not generating. The enriching sweep times a stall from it.';

create or replace function internal.places_stamp_generating_since()
 returns trigger
 language plpgsql
 set search_path to pg_catalog, pg_temp
as $function$
begin
  if new.content_status is distinct from 'generating'::public.content_state then
    new.generating_since := null;
  elsif tg_op = 'INSERT' or old.content_status is distinct from 'generating'::public.content_state then
    new.generating_since := now();
  else
    new.generating_since := coalesce(old.generating_since, now());
  end if;
  return new;
end;
$function$;
revoke all on function internal.places_stamp_generating_since() from public, anon, authenticated;

drop trigger if exists places_stamp_generating_since on public.places;
create trigger places_stamp_generating_since
  before insert or update on public.places
  for each row execute function internal.places_stamp_generating_since();

-- Backfill without bumping updated_at (a stamp is not an edit).
alter table public.places disable trigger places_set_updated_at;
update public.places p
   set generating_since = greatest(
         (select max(r.started_at) from public.place_enrichment_runs r where r.place_id = p.id),
         p.updated_at
       )
 where p.content_status = 'generating'
   and p.generating_since is null;
alter table public.places enable trigger places_set_updated_at;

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
       and coalesce(p.generating_since, p.updated_at) < now() - older_than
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
