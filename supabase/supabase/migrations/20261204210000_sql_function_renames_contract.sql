-- MESITA-5454 8b (MESITA-5515): contract of MESITA-5514 (#5425, live).
--
-- Every Edge Function, SQL body and cron.job calls the new names; the ten
-- old-name wrappers kept for the deploy window go. The one-argument
-- bump_reservation_call_counter(uuid) overload had no caller (the call
-- engine passes the place's local day) and goes with them.

drop function public.apply_place_request(uuid, uuid);
drop function public.bump_reservation_call_counter(uuid, date);
drop function public.bump_reservation_call_counter(uuid);
drop function public.open_place_enrichment_run(uuid, text, text, jsonb, text, integer, uuid, jsonb);
drop function public.close_place_enrichment_run(uuid, text, text, text, numeric, jsonb, jsonb);
drop function public.close_stale_place_enrichment_runs();
drop function public.unstick_enriching_places(interval);
drop function public.expire_saved_location_names();
drop function public.recompute_place_boost(uuid);
drop function public.recompute_due_place_boosts();
drop function public.record_premier_ad(uuid, text);

-- The sweep's log line still said its old name.
do $log$ begin
  execute replace(pg_get_functiondef('public.place_enrichment_unstick(interval)'::regprocedure),
    'raise log ''unstick_enriching_places:', 'raise log ''place_enrichment_unstick:');
end $log$;
