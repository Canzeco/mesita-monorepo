-- MESITA-7879 · MESITA-7935 · MESITA-7930 · MESITA-8000 · MESITA-8006:
-- five catalog-only fixes. No function body and no row changes.
--
-- Read on production, read-only, 2026-12-25, before writing this:
--
-- 1. MESITA-7879 (PA-SEARCH-PATH). Nine SECURITY DEFINER functions did not name
--    pg_temp, so Postgres searched it first for relations. The issue listed a
--    tenth, place_impressions_count, dropped since by 20270211232200. As in
--    MESITA-6412, each keeps its schemas in the order Postgres already used:
--    pg_catalog, searched first when it is not named, is now named first, and
--    pg_temp is last. No body creates or reads a temp table.
--
-- 2. MESITA-7935. Four internal functions had a NULL ACL, so PUBLIC could
--    execute them. Two are CHECK helpers, and Postgres checks EXECUTE on those
--    as the role that writes the row: cashback_defaults
--    (cashback_defaults_voucher_prices_check) and platform_prices (three
--    platform_prices_*_cents_check). Only postgres and service_role hold
--    grants on those tables, and Edge Functions write them as service_role, so
--    service_role keeps EXECUTE. The other two are trigger functions, whose
--    EXECUTE is not checked when the trigger fires.
--
-- 3. MESITA-7930. admin_operator_events_verb_created_idx: 16 kB, idx_scan 4,
--    last 2026-11-09 (stats never reset); admin_operator_events_created_idx,
--    which serves the one reader, has 152. No code filters by verb.
--
-- 4. MESITA-8000. The comment on place_families said eight rows; it holds 26.
--
-- 5. MESITA-8006. The MESITA-7833 backup table had row security off. Its ACL is
--    {postgres=arwdDxtm/postgres}: no client grant to revoke. No policy.
--
-- Rollback, in a follow-up migration:
--   1. alter function ... set search_path = public    on the eight public ones;
--      alter function internal.prune_logs() set search_path = '';
--   2. grant execute on the four functions to public (what a NULL ACL means);
--      revoke execute on the two CHECK helpers from service_role;
--   3. create index admin_operator_events_verb_created_idx
--        on public.admin_operator_events using btree (verb, created_at desc);
--   4. comment on table public.place_families is 'Place family vocabulary — eight rows: seven guest pills plus `undefined`, always last (MESITA-1857, was `place_super_categories`). A family is a set of Atlas categories; a category may belong to two. Vocabulary. Client roles: SELECT only.';
--   5. alter table internal.place_manual_premier_ended_by_7833_backup
--        disable row level security;

set lock_timeout = '3s';

-- 1. was: public
alter function public.reservation_insert_capped(uuid, uuid, text, timestamptz, integer, text, text, text, uuid, integer, text, timestamptz, integer, timestamptz, boolean, text)
  set search_path = pg_catalog, public, pg_temp;
alter function public.reservation_move_take(uuid, timestamptz, integer, uuid)
  set search_path = pg_catalog, public, pg_temp;
alter function public.reservation_month_used(uuid, timestamptz)
  set search_path = pg_catalog, public, pg_temp;
alter function public.partner_code_renews(text)
  set search_path = pg_catalog, public, pg_temp;
alter function public.place_views_log(uuid, timestamptz, integer, text, text, bigint, text[])
  set search_path = pg_catalog, public, pg_temp;
alter function public.place_impressions_add(uuid[], text)
  set search_path = pg_catalog, public, pg_temp;
alter function public.place_impressions_days(uuid, text, integer)
  set search_path = pg_catalog, public, pg_temp;
alter function public.place_impressions_sources(uuid, timestamptz)
  set search_path = pg_catalog, public, pg_temp;
-- was: ""
alter function internal.prune_logs()
  set search_path = pg_catalog, pg_temp;

-- 2.
revoke all on function
  internal.voucher_prices_valid(jsonb),
  internal.country_prices_valid(jsonb),
  internal.platform_prices_log(),
  internal.place_google_name_to_place()
  from public, anon, authenticated;
grant execute on function
  internal.voucher_prices_valid(jsonb),
  internal.country_prices_valid(jsonb)
  to service_role;

-- 3.
drop index if exists public.admin_operator_events_verb_created_idx;

-- 4.
comment on table public.place_families is
  'Place family vocabulary: 25 families plus `undefined`, always last (sort_order 999). The Enricher picks each place''s families; seed_place_families writes these rows. Vocabulary. Client roles: SELECT only.';

-- 5.
alter table internal.place_manual_premier_ended_by_7833_backup enable row level security;

reset lock_timeout;
