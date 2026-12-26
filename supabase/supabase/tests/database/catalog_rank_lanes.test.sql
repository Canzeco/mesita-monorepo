-- MESITA-4454 — catalog_rank_lanes: the Organic and Inorganic lanes in one
-- statement (E3, DX-n). Six fixture places (M-e): 0 reviews,
-- no stars, a Pro, a Max, a far Pro, and a family filter. No ad floor since
-- MESITA-5029. Since MESITA-5150 the Inorganic lane ranks every place
-- (`inorganic`), and `premier` is its Pro and Max ids; plan factors 1 · 2 · 3.
--
begin;

create extension if not exists pgtap with schema public;

select plan(30);

insert into public.places (id, slug, status, content_status, currency, name) values
  ('00000000-0000-4000-8000-000000445401', 'mesita-4454-a', 'active', 'ready', 'MXN', 'Lanes A'),
  ('00000000-0000-4000-8000-000000445402', 'mesita-4454-b', 'active', 'ready', 'MXN', 'Lanes B'),
  ('00000000-0000-4000-8000-000000445403', 'mesita-4454-c', 'active', 'ready', 'MXN', 'Lanes C'),
  ('00000000-0000-4000-8000-000000445404', 'mesita-4454-d', 'active', 'ready', 'MXN', 'Lanes D'),
  ('00000000-0000-4000-8000-000000445405', 'mesita-4454-e', 'active', 'ready', 'MXN', 'Lanes E'),
  ('00000000-0000-4000-8000-000000445406', 'mesita-4454-f', 'active', 'ready', 'MXN', 'Lanes F');
update public.places set family_keys = array['tacos'], lat = 25.670, lng = -100.30, business_status = 'OPERATIONAL' where id = '00000000-0000-4000-8000-000000445401';
update public.place_google set google_name = 'Lanes A', google_stars_overall = 4.5, google_review_count = 1000 where place_id = '00000000-0000-4000-8000-000000445401';
update public.place_enrichment set enrichment_sources = '{}'::jsonb where place_id = '00000000-0000-4000-8000-000000445401';
update public.places set family_keys = array['tacos'], lat = 25.671, lng = -100.30, business_status = 'OPERATIONAL' where id = '00000000-0000-4000-8000-000000445402';
update public.place_google set google_name = 'Lanes B', google_stars_overall = 4.0, google_review_count = 0 where place_id = '00000000-0000-4000-8000-000000445402';
update public.place_enrichment set enrichment_sources = '{}'::jsonb where place_id = '00000000-0000-4000-8000-000000445402';
update public.places set family_keys = array['coffee'], lat = 25.672, lng = -100.30, business_status = 'OPERATIONAL' where id = '00000000-0000-4000-8000-000000445403';
update public.place_google set google_name = 'Lanes C', google_stars_overall = null, google_review_count = 50 where place_id = '00000000-0000-4000-8000-000000445403';
update public.place_enrichment set enrichment_sources = '{}'::jsonb where place_id = '00000000-0000-4000-8000-000000445403';
update public.places set family_keys = array['dinner'], lat = 25.679, lng = -100.30, business_status = 'OPERATIONAL' where id = '00000000-0000-4000-8000-000000445404';
update public.place_google set google_name = 'Lanes D', google_stars_overall = 4.0, google_review_count = 100 where place_id = '00000000-0000-4000-8000-000000445404';
update public.place_enrichment set enrichment_sources = '{}'::jsonb where place_id = '00000000-0000-4000-8000-000000445404';
update public.places set family_keys = array['dinner'], lat = 25.688, lng = -100.30, business_status = 'OPERATIONAL' where id = '00000000-0000-4000-8000-000000445405';
update public.place_google set google_name = 'Lanes E', google_stars_overall = 4.8, google_review_count = 500 where place_id = '00000000-0000-4000-8000-000000445405';
update public.place_enrichment set enrichment_sources = '{}'::jsonb where place_id = '00000000-0000-4000-8000-000000445405';
update public.places set family_keys = array['coffee'], lat = 26.120, lng = -100.30, business_status = 'OPERATIONAL' where id = '00000000-0000-4000-8000-000000445406';
update public.place_google set google_name = 'Lanes F', google_stars_overall = 4.6, google_review_count = 300 where place_id = '00000000-0000-4000-8000-000000445406';
update public.place_enrichment set enrichment_sources = '{}'::jsonb where place_id = '00000000-0000-4000-8000-000000445406';
update public.places set premier_tier = 1
 where id in ('00000000-0000-4000-8000-000000445404', '00000000-0000-4000-8000-000000445406');
update public.places set premier_tier = 2 where id = '00000000-0000-4000-8000-000000445405';
-- The seed's places leave the ranked set, so counts are the fixture's own.
update public.places set content_status = 'generating'
 where id::text not like '00000000-0000-4000-8000-0000004454%';

-- One call shape: the recipe rows above.
create or replace function pg_temp.lanes(p_lat double precision, p_lng double precision, p_families text[])
returns jsonb language sql as $$
  select public.catalog_rank_lanes(
    p_lat => p_lat, p_lng => p_lng, p_families => p_families, p_known_families => array['tacos', 'coffee', 'dinner'], p_require_active => false,
    p_config => jsonb_build_object(
      'organic', jsonb_build_object('halfKm', 1, 'distanceExp', 2, 'googleExp', 0.5, 'premierExp', 0),
      'ad', jsonb_build_object('halfKm', 1, 'distanceExp', 2, 'googleExp', 0.5, 'premierExp', 1),
      'premier1', 2,
      'premier2', 3))
$$;

-- Ids as their fixture letters, in order.
create or replace function pg_temp.letters(p jsonb)
returns text language sql as $$
  select coalesce(string_agg(chr(64 + right(e #>> '{}', 1)::int), '' order by o), '')
    from jsonb_array_elements(p) with ordinality as t(e, o)
$$;

-- ━━━ The function and its door ━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━

-- MESITA-5030 appends two defaulted Offers exponents. Named calls that omit
-- them still resolve. MESITA-5036 drops p_repeat and p_ad_floor: 23.
-- MESITA-5242 appends two defaulted Timing factors: 25. MESITA-5250 appends
-- two defaulted Timing exponents and keeps the factors, ignored: 27.
-- MESITA-5252 drops the ignored factors: 25. MESITA-5287's Peak appended two
-- defaulted Peak exponents (27), ignored since Visiting hours retired Peak;
-- MESITA-5320 drops them: 25.
-- MESITA-5454: the recipe numbers travel as one jsonb (p_config); the gates
-- stay arguments. Six arguments.
select has_function('public', 'catalog_rank_lanes',
  array['double precision', 'double precision', 'text[]', 'text[]', 'boolean', 'jsonb'],
  'catalog_rank_lanes takes (p_lat, p_lng, p_families, p_known_families, p_require_active, p_config)');

select ok(
  has_function_privilege('service_role', 'public.catalog_rank_lanes(double precision, double precision, text[], text[], boolean, jsonb)', 'execute')
  and not has_function_privilege('anon', 'public.catalog_rank_lanes(double precision, double precision, text[], text[], boolean, jsonb)', 'execute')
  and not has_function_privilege('authenticated', 'public.catalog_rank_lanes(double precision, double precision, text[], text[], boolean, jsonb)', 'execute'),
  'service role only');

-- ━━━ Both lanes from a point ━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━

select is(pg_temp.letters(pg_temp.lanes(25.67, -100.30, array[]::text[]) -> 'ids'), 'ADEFBC',
  'Organic: the formula orders A, D, E, F; 0 reviews and no stars score 0 and sort last by distance');

select is(
  pg_temp.letters(public.catalog_rank_lanes(
    p_lat => 25.67, p_lng => -100.30, p_families => array[]::text[], p_known_families => array['tacos', 'coffee', 'dinner'], p_require_active => false,
    p_config => jsonb_build_object(
      'organic', jsonb_build_object('halfKm', 1, 'distanceExp', 2, 'googleExp', 0.5, 'premierExp', 0, 'commerceFactor', 1),
      'ad', jsonb_build_object('halfKm', 1, 'distanceExp', 2, 'googleExp', 0.5, 'premierExp', 1, 'commerceFactor', 1),
      'premier1', 2,
      'premier2', 3)) -> 'ids'),
  'ADEFBC',
  'Commerce Factor 1 and no commerce points is 1 + 1 × 0 = 1 for every place, so the order does not move (MESITA-7448)');

-- ━━━ Timing (MESITA-5250) ━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━

-- F is open every hour (00:00–00:00 each day, joined across midnight) with no
-- Visiting hours table: Rush now 1 (MESITA-5421, MESITA-6217). The others have no
-- hours: closed (MESITA-5318), so 0.01^exponent against F's 1^exponent.
update public.places
   set hours = (select jsonb_object_agg(d, '[{"open": "00:00", "close": "00:00"}]'::jsonb)
                  from unnest(array['sunday','monday','tuesday','wednesday','thursday','friday','saturday']) d),
       timezone = 'America/Monterrey'
 where id = '00000000-0000-4000-8000-000000445406';

select is(pg_temp.letters(pg_temp.lanes(25.67, -100.30, array[]::text[]) -> 'ids'), 'ADEFBC',
  'the Timing exponent defaults to 0 (off): open F keeps its place');

select is(
  pg_temp.letters(public.catalog_rank_lanes(
    p_lat => 25.67, p_lng => -100.30, p_families => array[]::text[], p_known_families => array['tacos', 'coffee', 'dinner'], p_require_active => false,
    p_config => jsonb_build_object(
      'organic', jsonb_build_object('halfKm', 1, 'distanceExp', 2, 'googleExp', 0.5, 'premierExp', 0, 'timingExp', 10),
      'ad', jsonb_build_object('halfKm', 1, 'distanceExp', 2, 'googleExp', 0.5, 'premierExp', 1),
      'premier1', 2,
      'premier2', 3)) -> 'ids'),
  'FADEBC',
  'a large organic Timing exponent lifts the one open place, far F, to the top');

-- The SQL half of the TS/SQL parity: the rows of
-- functions/_shared/discovery/availability.fixtures.ts, in order (a change there is a
-- change here). Visits tables are hourly: the hours of the listed 3-hour
-- stretches weigh 3, every other 1.
select is(
  (select jsonb_agg(round(public.discovery_availability(h::jsonb, z, null, t::timestamptz,
            public.discovery_visit_weights(h::jsonb, v::jsonb))::numeric, 4) order by n)
     from (values
       (1, '{"wednesday":[{"open":"08:00","close":"16:00"}]}', 'America/Mexico_City', '2026-12-03T00:00:00Z', null),
       (2, '{"wednesday":[{"open":"19:30","close":"23:00"}]}', 'America/Mexico_City', '2026-12-03T00:00:00Z', null),
       (3, '{"wednesday":[{"open":"12:00","close":"19:30"}]}', 'America/Mexico_City', '2026-12-03T00:00:00Z', null),
       (4, '{"wednesday":[{"open":"12:00","close":"20:00"}]}', 'America/Mexico_City', '2026-12-03T00:00:00Z', null),
       (5, '{"wednesday":[{"open":"18:30","close":"23:00"}]}', 'America/Mexico_City', '2026-12-03T00:00:00Z', null),
       (6, '{"wednesday":[{"open":"12:00","close":"22:00"}]}', 'America/Mexico_City', '2026-12-03T00:00:00Z', null),
       (7, '{"wednesday":[{"open":"12:00","close":"18:30"}]}', 'America/Mexico_City', '2026-12-03T00:00:00Z', null),
       (8, '{"sunday":[{"open":"00:00","close":"00:00"}],"monday":[{"open":"00:00","close":"00:00"}],"tuesday":[{"open":"00:00","close":"00:00"}],"wednesday":[{"open":"00:00","close":"00:00"}],"thursday":[{"open":"00:00","close":"00:00"}],"friday":[{"open":"00:00","close":"00:00"}],"saturday":[{"open":"00:00","close":"00:00"}]}', 'America/Mexico_City', '2026-12-03T05:00:00Z', null),
       (9, '{"wednesday":[{"open":"18:00","close":"24:00"}],"thursday":[{"open":"00:00","close":"02:00"}]}', 'America/Mexico_City', '2026-12-03T05:00:00Z', null),
       (10, '{"wednesday":[{"open":"20:00","close":"03:00"}]}', 'America/Mexico_City', '2026-12-03T05:00:00Z', null),
       (11, '{"wednesday":[{"open":"13:00","close":"15:30"},{"open":"16:00","close":"23:00"}]}', 'America/Mexico_City', '2026-12-02T20:00:00Z', null),
       (12, '{}', 'America/Mexico_City', '2026-12-03T00:00:00Z', null),
       (13, '{"saturday":[{"open":"20:00","close":"03:00"}]}', 'America/Tijuana', '2026-11-01T07:30:00Z', null),
       (14, '{"wednesday":[{"open":"12:00","close":"22:00"}]}', 'America/Mexico_City', '2026-12-03T00:00:00Z', '{"share":{"sunday":[1,1,1,1,1,1,1,1,1,1,1,1,1,1,1,1,1,1,1,1,1,1,1,1],"monday":[1,1,1,1,1,1,1,1,1,1,1,1,1,1,1,1,1,1,1,1,1,1,1,1],"tuesday":[1,1,1,1,1,1,1,1,1,1,1,1,1,1,1,1,1,1,1,1,1,1,1,1],"wednesday":[1,1,1,1,1,1,1,1,1,1,1,1,1,1,1,1,1,1,3,3,3,3,3,3],"thursday":[1,1,1,1,1,1,1,1,1,1,1,1,1,1,1,1,1,1,1,1,1,1,1,1],"friday":[1,1,1,1,1,1,1,1,1,1,1,1,1,1,1,1,1,1,1,1,1,1,1,1],"saturday":[1,1,1,1,1,1,1,1,1,1,1,1,1,1,1,1,1,1,1,1,1,1,1,1]}}'),
       (15, '{"wednesday":[{"open":"12:00","close":"22:00"}]}', 'America/Mexico_City', '2026-12-03T00:00:00Z', '{"share":{"sunday":[1,1,1,1,1,1,1,1,1,1,1,1,1,1,1,1,1,1,1,1,1,1,1,1],"monday":[1,1,1,1,1,1,1,1,1,1,1,1,1,1,1,1,1,1,1,1,1,1,1,1],"tuesday":[1,1,1,1,1,1,1,1,1,1,1,1,1,1,1,1,1,1,1,1,1,1,1,1],"wednesday":[1,1,1,1,1,1,1,1,1,1,1,1,3,3,3,1,1,1,1,1,1,1,1,1],"thursday":[1,1,1,1,1,1,1,1,1,1,1,1,1,1,1,1,1,1,1,1,1,1,1,1],"friday":[1,1,1,1,1,1,1,1,1,1,1,1,1,1,1,1,1,1,1,1,1,1,1,1],"saturday":[1,1,1,1,1,1,1,1,1,1,1,1,1,1,1,1,1,1,1,1,1,1,1,1]}}'),
       (16, '{"wednesday":[{"open":"12:00","close":"22:00"}]}', 'America/Mexico_City', '2026-12-03T00:00:00Z', '{"share":{"sunday":[1,1,1,1,1,1,1,1,1,1,1,1,1,1,1,1,1,1,1,1,1,1,1,1],"monday":[1,1,1,1,1,1,1,1,1,1,1,1,1,1,1,1,1,1,1,1,1,1,1,1],"tuesday":[1,1,1,1,1,1,1,1,1,1,1,1,1,1,1,1,1,1,1,1,1,1,1,1],"wednesday":[1,1,1,1,1,1,1,1,1,1,1,1,1,1,1,1,1,1,1,1,1,1,1,1],"thursday":[1,1,1,1,1,1,1,1,1,1,1,1,1,1,1,1,1,1,1,1,1,1,1,1],"friday":[1,1,1,1,1,1,1,1,1,1,1,1,1,1,1,1,1,1,1,1,1,1,1,1],"saturday":[1,1,1,1,1,1,1,1,1,1,1,1,1,1,1,1,1,1,1,1,1,1,1,1]}}'),
       (17, '{"thursday":[{"open":"20:00","close":"03:00"}]}', 'America/Mexico_City', '2026-12-04T07:00:00Z', '{"share":{"sunday":[1,1,1,1,1,1,1,1,1,1,1,1,1,1,1,1,1,1,1,1,1,1,1,1],"monday":[1,1,1,1,1,1,1,1,1,1,1,1,1,1,1,1,1,1,1,1,1,1,1,1],"tuesday":[1,1,1,1,1,1,1,1,1,1,1,1,1,1,1,1,1,1,1,1,1,1,1,1],"wednesday":[1,1,1,1,1,1,1,1,1,1,1,1,1,1,1,1,1,1,1,1,1,1,1,1],"thursday":[1,1,1,1,1,1,1,1,1,1,1,1,1,1,1,1,1,1,1,1,1,1,1,1],"friday":[3,3,3,1,1,1,1,1,1,1,1,1,1,1,1,1,1,1,1,1,1,1,1,1],"saturday":[1,1,1,1,1,1,1,1,1,1,1,1,1,1,1,1,1,1,1,1,1,1,1,1]}}')
     ) v(n, h, z, t, v)),
  '[0.2625, 10.2375, 8.6625, 8.6625, 8.2425, 7.4025, 5.0625, 1, 8.925, 10.4625, 8.4525, null, 10.1625, 12.1625, 4.725, 7.4025, 15.7702]'::jsonb,
  'discovery_availability matches the shared fixtures (MESITA-6217: Rush now, the average of five periods from this hour, this hour''s Rush when open then the Rush of the next 1, 16, 81 and 256 hours): closed, opening, closing, 24/7, midnight join, overnight, split shift, no hours, Tijuana on its own clock, busy and quiet evenings, a flat week, a club after midnight');

select ok(
  not has_function_privilege('anon', 'public.discovery_availability(jsonb, text, double precision, timestamptz, double precision[])', 'execute')
  and not has_function_privilege('authenticated', 'public.discovery_availability(jsonb, text, double precision, timestamptz, double precision[])', 'execute')
  and not has_function_privilege('anon', 'public.discovery_visit_weights(jsonb, jsonb)', 'execute')
  and to_regprocedure('public.discovery_availability(jsonb, text, double precision, timestamptz)') is null
  and to_regprocedure('public.discovery_open_now(jsonb, text, double precision, timestamptz)') is null
  and to_regprocedure('public.discovery_timing_weights()') is null
  and not has_function_privilege('anon', 'public.discovery_timing_periods()', 'execute')
  and to_regprocedure('public.discovery_peak(jsonb, text[], text, double precision, timestamptz)') is null
  and not exists (select 1 from information_schema.columns
                    where table_schema = 'public' and table_name in ('places', 'place_enrichment') and column_name = 'peak_hours'),
  'no client role can call discovery_availability or discovery_visit_weights; the 4-argument discovery_availability, discovery_open_now and discovery_peak are gone; no place table has peak_hours (MESITA-5320)');

select is(pg_temp.letters(pg_temp.lanes(25.67, -100.30, array[]::text[]) -> 'inorganic'), 'AEDFBC',
  'Inorganic ranks every place (MESITA-5150): no-plan A next door beats Max E 2 km out at exponent 1');

select is(pg_temp.letters(pg_temp.lanes(25.67, -100.30, array[]::text[]) -> 'premier'), 'EDF',
  'premier is the Inorganic order''s Pro and Max ids: Max E above Pro D; far F is last, never cut (MESITA-5029)');

select is(
  pg_temp.letters(public.catalog_rank_lanes(
    p_lat => 25.67, p_lng => -100.30, p_families => array[]::text[], p_known_families => array['tacos', 'coffee', 'dinner'], p_require_active => false,
    p_config => jsonb_build_object(
      'organic', jsonb_build_object('halfKm', 1, 'distanceExp', 2, 'googleExp', 0.5, 'premierExp', 0),
      'ad', jsonb_build_object('halfKm', 1, 'distanceExp', 2, 'googleExp', 0.5, 'premierExp', 4),
      'premier1', 2,
      'premier2', 3)) -> 'inorganic'),
  'EDAFBC',
  'a larger Premier exponent lifts Pro and Max above the no-plan place next door');

select ok(not (pg_temp.lanes(25.67, -100.30, array[]::text[]) ? 'below_floor'),
  'no ad floor (MESITA-5029): the answer has no below_floor (MESITA-5036)');

select is((pg_temp.lanes(25.67, -100.30, array[]::text[]) ->> 'inorganic_total')::int, 6,
  'inorganic_total counts every gated place (MESITA-5150)');

select is((pg_temp.lanes(25.67, -100.30, array[]::text[]) ->> 'read')::int, 6,
  'read counts the gated places');

-- ━━━ No repeat penalty (MESITA-4463) ━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━

-- The penalty's argument and the floor's are gone from the signature
-- (MESITA-5036), so no caller can send them.
select ok(
  not exists (select 1 from pg_proc p
               where p.proname = 'catalog_rank_lanes' and p.pronamespace = 'public'::regnamespace
                 and p.proargnames && array['p_repeat', 'p_ad_floor', 'p_organic_timing', 'p_ad_timing',
                                             'p_organic_peak_exp', 'p_ad_peak_exp']),
  'catalog_rank_lanes takes no p_repeat, no p_ad_floor, no old Timing factor (MESITA-5252) and no Peak exponent (MESITA-5320)');

select ok(
  (select c.discovery_config #> '{params,variety}' is null from public.app_config c where c.id = 1),
  'params.variety is gone from the live config');

select ok(
  (select c.discovery_config #> '{params,mix,proFactor}' is null and c.discovery_config #> '{params,mix,maxFactor}' is null
     from public.app_config c where c.id = 1),
  'the Pro and Max factor knobs are gone from the config (MESITA-5150)');

-- ━━━ 0 turns a factor off; the Map can use distance (MESITA-7432) ━━━━━━━━━━

create or replace function pg_temp.catalog_with(p_row jsonb)
returns text language sql as $$
  select pg_temp.letters(public.catalog_rank_lanes(
    p_lat => 25.67, p_lng => -100.30, p_families => array[]::text[], p_known_families => array['tacos', 'coffee', 'dinner'], p_require_active => false,
    p_config => jsonb_build_object('organic', p_row, 'ad', p_row, 'premier1', 2, 'premier2', 2)) -> 'ids')
$$;
create or replace function pg_temp.map_with(p_row jsonb)
returns text language sql as $$
  select pg_temp.letters(public.map_rank_lanes(
    p_lat => 25.67, p_lng => -100.30, p_radius_km => 100,
    p_south => 24, p_north => 27, p_west => -102, p_east => -99,
    p_families => array[]::text[], p_known_families => array['tacos', 'coffee', 'dinner'], p_require_active => false,
    p_config => jsonb_build_object('organic', p_row, 'ad', p_row, 'premier1', 2, 'premier2', 2), p_limit => 10) -> 'ids')
$$;

select is(pg_temp.catalog_with('{"halfKm": 1, "distanceExp": 2, "googleExp": 0}'), 'ABCDEF',
  'Google 0 is off: only distance orders, places with no reviews or stars included');
select is(pg_temp.catalog_with('{"halfKm": 1, "distanceExp": 0, "googleExp": 0.5}'), 'AEFDBC',
  'Distance 0 is off: Google alone orders, far F included');
select is(pg_temp.map_with('{"halfKm": 1, "distanceExp": 0, "googleExp": 0}'), 'ABCDEF',
  'the Map with both off ties every place, by id');
select is(left(pg_temp.map_with('{"halfKm": 1, "distanceExp": 0, "googleExp": 0.5}'), 4), 'AEFD',
  'the Map with Distance 0 orders by Google alone');
select is(left(pg_temp.map_with('{"halfKm": 1, "distanceExp": 2, "googleExp": 0.5}'), 4), 'ADEF',
  'the Map with a Distance uses it: D, close, passes E and F');

-- ━━━ The family filter ━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━

select is(pg_temp.letters(pg_temp.lanes(25.67, -100.30, array['coffee']) -> 'ids'), 'FC',
  'a family filter gates both lanes: coffee is F then C');

select is(
  jsonb_build_object(
    'premier', pg_temp.lanes(25.67, -100.30, array['coffee']) -> 'premier',
    'inorganic_total', pg_temp.lanes(25.67, -100.30, array['coffee']) -> 'inorganic_total',
    'read', pg_temp.lanes(25.67, -100.30, array['coffee']) -> 'read'),
  '{"premier": ["00000000-0000-4000-8000-000000445406"], "inorganic_total": 2, "read": 2}'::jsonb,
  'coffee has one Premier place, far away: still an ad (MESITA-5029); both coffee places are in the lane');

-- ━━━ No point: Proximity abstains at 1 ━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━

select is(pg_temp.letters(pg_temp.lanes(null, null, array[]::text[]) -> 'premier'), 'EFD',
  'no point: every Premier place, ordered by Popularity × premierFactor');

select is((pg_temp.lanes(null, null, array[]::text[]) ->> 'inorganic_total')::int, 6,
  'no point: every gated place is counted');

-- ━━━ The seed: absent keys only ━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━

select is(
  (select array_agg(k order by k) from public.app_config c,
          jsonb_object_keys(c.discovery_config #> '{params,recipes}') k where c.id = 1),
  array['map', 'mapPremier', 'nearby', 'nearbyPremier', 'popular', 'popularPremier'],
  'the six stored feed lanes: Premier split (MESITA-5176), the Map its own pair (MESITA-5202)');

select ok(
  (select c.discovery_config #> '{params,recipes,map}' = c.discovery_config #> '{params,recipes,popular}'
          and c.discovery_config #> '{params,recipes,mapPremier}' = c.discovery_config #> '{params,recipes,popularPremier}'
     from public.app_config c where c.id = 1),
  'the Map lanes start as copies of the Popular pair, so the Map does not reorder (MESITA-5202)');

select is(
  (select jsonb_build_array(
            c.discovery_config #> '{params,recipes,nearby}',
            c.discovery_config #> '{params,recipes,nearbyPremier}',
            c.discovery_config #> '{params,recipes,popularPremier}')
     from public.app_config c where c.id = 1),
  '[{"halfKm": 0.5, "distanceExp": 4, "googleExp": 0.33, "starsExp": 2, "foursquareExponent": 20, "batch": 10},
    {"halfKm": 5, "distanceExp": 4, "googleExp": 0.17, "starsExp": 2, "foursquareExponent": 0.5, "premierExp": 2, "batch": 10},
    {"halfKm": 5, "distanceExp": 4, "googleExp": 0.17, "starsExp": 2, "foursquareExponent": 0.5, "premierExp": 2, "batch": 10}]'::jsonb,
  'both Premier lanes copy the old Premier row; Premier squares the plan (MESITA-5150, MESITA-5176); MESITA-6531 wrote starsExp and stripped the forced and unread numbers; MESITA-6911 set the Google Stars exponent to 2');

select is(
  (select c.discovery_config #> '{params,mix}' from public.app_config c where c.id = 1),
  '{"temperature": {"nearby": 0.25, "family": 0.5, "popular": 1}, "adEvery": 1}'::jsonb,
  'params.mix is seeded, its adFloor is gone (MESITA-5029); Nearby 0.25, Family 0.5 (MESITA-5170)');

select * from finish();
rollback;
