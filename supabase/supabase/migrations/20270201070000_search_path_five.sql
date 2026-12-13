-- MESITA-6824 — five SECURITY DEFINER functions pin search_path with pg_catalog
-- first and pg_temp last.
--
-- The weekly pipeline audit (PA-SEARCH-PATH:form, MESITA-6202) flags every
-- SECURITY DEFINER function in public or internal whose search_path is not
-- `pg_catalog, ..., pg_temp`: without pg_temp named, Postgres searches it
-- first, so a caller's temp table could shadow a real one. MESITA-6412 fixed
-- the earlier 18; these five were written later with `search_path = public`
-- (read from production pg_proc, 2026-12-13). The bodies do not change.

alter function public.place_invite_accept(text, uuid)
  set search_path = pg_catalog, public, pg_temp;

alter function public.premier_renewal_remind(uuid, timestamp with time zone, uuid, text, integer, text)
  set search_path = pg_catalog, public, pg_temp;

alter function public.premier_subscription_notice(uuid, text, text)
  set search_path = pg_catalog, public, pg_temp;

alter function public.premier_take_over_notice(uuid)
  set search_path = pg_catalog, public, pg_temp;

alter function public.wallet_notify_purchase_credited(uuid, timestamp with time zone)
  set search_path = pg_catalog, public, pg_temp;
