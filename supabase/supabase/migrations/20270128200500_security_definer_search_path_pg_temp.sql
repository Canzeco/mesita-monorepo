-- MESITA-6412: every SECURITY DEFINER function pins search_path with
-- pg_catalog first and pg_temp last.
--
-- The weekly pipeline-audit (`PA-SEARCH-PATH:form`, rule from MESITA-6202)
-- flagged these. When a function's search_path does not name pg_temp,
-- Postgres searches pg_temp FIRST for relations, so a caller could create a
-- temp table that shadows a public one inside a definer function. Naming
-- pg_temp last closes that; naming pg_catalog first keeps the order Postgres
-- already used implicitly.
--
-- Read from the cloud on 2026-12-08 with the audit's own SEARCH_PATH_SQL: 19
-- functions (the issue's 18 plus funnel_step). Each keeps the schemas it
-- already had, so every name in every body resolves exactly as before:
--   - pinned to public (or pg_catalog, public) -> pg_catalog, public, pg_temp
--   - pinned to "" or pg_catalog alone         -> pg_catalog, pg_temp
-- Bodies are not touched.
--
-- Rollback: ALTER FUNCTION ... SET search_path back to the value in each
-- comment below. Nothing else changes.

-- was: pg_catalog, public
alter function public.admin_revoke_admin(text)
  set search_path = pg_catalog, public, pg_temp;
-- was: public
alter function public.consumer_instagram_set_handle(uuid, text, boolean)
  set search_path = pg_catalog, public, pg_temp;
-- was: public
alter function public.discovery_growth_bases(boolean, text[], timestamptz)
  set search_path = pg_catalog, public, pg_temp;
-- was: public
alter function public.funnel_step(text, uuid, uuid, text, uuid, text)
  set search_path = pg_catalog, public, pg_temp;
-- was: public
alter function internal.platform_prices_log()
  set search_path = pg_catalog, public, pg_temp;
-- was: public
alter function public.is_super_admin()
  set search_path = pg_catalog, public, pg_temp;
-- was: pg_catalog
alter function public.is_timezone_name(text)
  set search_path = pg_catalog, pg_temp;
-- was: public
alter function public.pay_bill_send(uuid, uuid, integer, integer, integer, text, integer, timestamptz)
  set search_path = pg_catalog, public, pg_temp;
-- was: ""
alter function public.place_enrichment_unstick(interval)
  set search_path = pg_catalog, pg_temp;
-- was: public
alter function public.place_monitor_list(uuid, boolean, text, text, uuid, jsonb)
  set search_path = pg_catalog, public, pg_temp;
-- was: public
alter function public.place_scan_epoch_bump(uuid, uuid)
  set search_path = pg_catalog, public, pg_temp;
-- was: public
alter function public.place_visit_rows(uuid, boolean)
  set search_path = pg_catalog, public, pg_temp;
-- was: public
alter function public.place_write(uuid, jsonb, timestamptz)
  set search_path = pg_catalog, public, pg_temp;
-- was: ""
alter function public.service_instagram_token_set(text, timestamptz)
  set search_path = pg_catalog, pg_temp;
-- was: ""
alter function public.service_instagram_token()
  set search_path = pg_catalog, pg_temp;
-- was: public
alter function public.wallet_gift_link_guard(text, integer, boolean, boolean)
  set search_path = pg_catalog, public, pg_temp;
-- was: public
alter function public.wallet_refund_begin(uuid, uuid, integer, integer, uuid, boolean)
  set search_path = pg_catalog, public, pg_temp;
-- was: public
alter function public.wallet_send_credit(uuid, uuid, integer, text, boolean, uuid, text, integer, text)
  set search_path = pg_catalog, public, pg_temp;
-- was: public
alter function public.wallet_settle_batch(integer)
  set search_path = pg_catalog, public, pg_temp;
