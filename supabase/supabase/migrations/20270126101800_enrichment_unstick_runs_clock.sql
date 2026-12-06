-- MESITA-6197 — the stuck-enrichment reset times the stall from the run.
--
-- place_enrichment_unstick put a place back from 'generating' once
-- places.updated_at was older than the bound (6 hours), but updated_at is
-- refreshed by any write to the place: an editor saving a field, a vote, a
-- sync. A place whose enrichment died kept getting a fresh clock and stayed
-- 'generating' while anyone touched it.
--
-- Now the clock is the place's newest enrichment run: the latest
-- place_enrichment_runs.started_at (a run is closed 'abandoned' after 15
-- minutes by place_enrichment_runs_close_stale, so the newest run, open or
-- closed, is when the work last began). A place with no run at all (enriched
-- before runs were recorded) keeps the old clock, updated_at. Nothing else
-- changes: the same reset to 'ready' or 'failed', the same bound, the same
-- count answered.
--
-- Idempotent (create or replace; grants stay). Rollback: compare p.updated_at
-- alone again.

create or replace function public.place_enrichment_unstick(older_than interval default '06:00:00'::interval)
 returns integer
 language plpgsql
 security definer
 set search_path to ''
as $function$
declare v_n integer;
begin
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
         ) < now() - older_than;
  get diagnostics v_n = row_count;
  if v_n > 0 then
    raise log 'place_enrichment_unstick: % place(s) left enriching longer than % were reset', v_n, older_than;
  end if;
  return v_n;
end;
$function$;
