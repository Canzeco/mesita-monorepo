-- MESITA-7285: public.place_charge_tries is gone. Nothing has written it
-- since place charges were dropped (20261201060000_drop_place_charges.sql);
-- it holds 0 rows. internal.prune_logs, its only reader, stops naming it
-- first, then the table goes.

create or replace function internal.prune_logs()
 returns jsonb
 language plpgsql
 security definer
 set search_path to ''
as $function$
declare
  v_n bigint;
  v_out jsonb := '{}'::jsonb;
begin
  delete from public.place_create_ip_hits where hour < now() - interval '7 days';
  get diagnostics v_n = row_count; v_out := v_out || jsonb_build_object('place_create_ip_hits', v_n);

  delete from public.place_verification_sends where sent_at < now() - interval '30 days';
  get diagnostics v_n = row_count; v_out := v_out || jsonb_build_object('place_verification_sends', v_n);

  delete from public.reservation_call_counters where day < (now() - interval '30 days')::date;
  get diagnostics v_n = row_count; v_out := v_out || jsonb_build_object('reservation_call_counters', v_n);

  delete from public.place_open_events where created_at < now() - interval '180 days';
  get diagnostics v_n = row_count; v_out := v_out || jsonb_build_object('place_open_events', v_n);

  delete from public.place_enrichment_events where created_at < now() - interval '180 days';
  get diagnostics v_n = row_count; v_out := v_out || jsonb_build_object('place_enrichment_events', v_n);

  delete from public.consumer_analytics_events where created_at < now() - interval '180 days';
  get diagnostics v_n = row_count; v_out := v_out || jsonb_build_object('consumer_analytics_events', v_n);

  delete from public.wallet_reconcile_runs where ran_at < now() - interval '180 days';
  get diagnostics v_n = row_count; v_out := v_out || jsonb_build_object('wallet_reconcile_runs', v_n);

  delete from public.admin_operator_events where created_at < now() - interval '365 days';
  get diagnostics v_n = row_count; v_out := v_out || jsonb_build_object('admin_operator_events', v_n);

  return v_out;
end;
$function$;
revoke all on function internal.prune_logs() from public, anon, authenticated;
comment on function internal.prune_logs() is
  'MESITA-6195: deletes rate-limit and log rows past a window set per table (ip hits 7 days; verification sends and reservation call counters 30; open, enrichment, analytics and reconcile events 180; admin operator events 365) and answers the count per table. Run nightly by the prune-logs pg_cron job. place_events and share_opens are kept on purpose. MESITA-7285: place_charge_tries is gone.';

drop table if exists public.place_charge_tries;
