-- MESITA-6926: the hourly sweep never hides a place. Create writes a door
-- profile before the first build, so a run that died puts the place back to
-- `ready` whether or not it was ever enriched, and a place still `building`
-- is published (`active`). A never-enriched place still gets one closed
-- `abandoned` run row, so the views' retry cap counts the dead run.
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
       set content_status = 'ready'::public.content_state,
           status = case when p.status::text = 'building' then 'active'::public.place_state else p.status end
      from public.places src
      left join public.place_enrichment e on e.place_id = src.id
     where p.id = src.id
       and p.content_status = 'generating'
       and coalesce(p.generating_since, p.updated_at) < now() - older_than
    returning p.id, e.enriched_at
  ), recorded as (
    insert into public.place_enrichment_runs
      (place_id, trigger_key, seeded_by, entry_stage, started_at, ended_at,
       outcome, end_reason, stage_reached, meta)
    select r.id, 'manual', 'unstick', 'first', now(), now(),
           'abandoned', 'No stop arrived; place_enrichment_unstick reset the place to ready',
           'failed', jsonb_build_object('source', 'unstick', 'older_than', older_than::text)
      from reset r
     where r.enriched_at is null
    returning 1
  ), published as (
    -- A building place no run holds (its start never claimed it) goes live
    -- with its door profile once it is older than the window.
    update public.places p
       set status = 'active'::public.place_state
     where p.status::text = 'building'
       and p.content_status <> 'generating'
       and p.created_at < now() - older_than
    returning p.id
  )
  select (select count(*) from reset) + (select count(*) from published) into v_n;
  if v_n > 0 then
    raise log 'place_enrichment_unstick: % place(s) reset or published after %', v_n, older_than;
  end if;
  return v_n;
end;
$function$;
