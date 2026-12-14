-- MESITA-6911 — stars act only inside Google: Google = ((1 − w) × stars^S ×
-- reviews + w × stars^(S − 1) × growth) ^ Google exponent, S the lane's Google
-- Stars exponent (stored `starsExp`). No outer (stars ÷ 5)^S factor.
--
-- Two fixture places, no anchor (Proximity 1), no review history (w = 0):
-- 1 has 5.0 stars × 100 reviews, 2 has 4.0 stars × 120. S = 1 scores 500
-- against 480 (1 first), S = 0 leaves stars out, 100 against 120 (2 first),
-- S = 2 scores 2,500 against 1,920 (1 first). Only the fixture's ids are read.

begin;

create extension if not exists pgtap with schema public;

select plan(6);

insert into public.places (id, slug, status, content_status, currency, name) values
  ('00000000-0000-4000-8000-000000691201', 'mesita-6911-s1', 'active', 'ready', 'MXN', 'Stars 1'),
  ('00000000-0000-4000-8000-000000691202', 'mesita-6911-s2', 'active', 'ready', 'MXN', 'Stars 2');
update public.places p
   set family_keys = array['tacos'], lng = -100.30, lat = 25.670, business_status = 'OPERATIONAL'
 where p.id::text like '00000000-0000-4000-8000-0000006912%';
update public.place_google set google_name = 'Stars', google_stars_overall = 5.0, google_review_count = 100
 where place_id = '00000000-0000-4000-8000-000000691201';
update public.place_google set google_name = 'Stars', google_stars_overall = 4.0, google_review_count = 120
 where place_id = '00000000-0000-4000-8000-000000691202';
update public.place_enrichment set enrichment_sources = '{}'::jsonb
 where place_id::text like '00000000-0000-4000-8000-0000006912%';

create or replace function pg_temp.digits(p jsonb)
returns text language sql as $$
  select coalesce(string_agg(right(e #>> '{}', 1), '' order by o), '')
    from jsonb_array_elements(p) with ordinality as t(e, o)
   where (e #>> '{}') like '00000000-0000-4000-8000-0000006912%'
$$;

-- Home's organic lane with Google exponent 1 and Google Stars exponent p_s
-- (null: the key is absent).
create or replace function pg_temp.order_with(p_s double precision)
returns text language sql as $$
  select pg_temp.digits(public.catalog_rank_lanes(
    p_lat => null, p_lng => null, p_families => array[]::text[], p_known_families => array['tacos'], p_require_active => false,
    p_config => jsonb_build_object(
      'organic', jsonb_strip_nulls(jsonb_build_object('googleExp', 1, 'premierExp', 0, 'starsExp', p_s)),
      'ad', jsonb_strip_nulls(jsonb_build_object('googleExp', 1, 'premierExp', 0, 'starsExp', p_s)),
      'premier1', 2,
      'premier2', 3)) -> 'ids')
$$;

select is(pg_temp.order_with(1), '12', 'S = 1 is the old base, stars × reviews: 500 beats 480');
select is(pg_temp.order_with(0), '21', 'S = 0 leaves stars out: 120 reviews beat 100');
select is(pg_temp.order_with(2), '12', 'S = 2 squares stars inside Google: 2,500 beats 1,920');
select is(pg_temp.order_with(null), '12', 'an absent Google Stars exponent reads 1');

select ok(
  (select bool_and(position('p.stars_clamped / 5' in pg_get_functiondef(f)) = 0
                   and position('power(p.stars_clamped, v_organic_stars_exp - 1)' in pg_get_functiondef(f)) > 0
                   and position('power(p.stars_clamped, v_ad_stars_exp - 1)' in pg_get_functiondef(f)) > 0)
     from unnest(array[
       'public.catalog_rank_lanes(double precision,double precision,text[],text[],boolean,jsonb)'::regprocedure,
       'public.map_rank_lanes(double precision,double precision,double precision,double precision,double precision,double precision,double precision,text[],text[],boolean,jsonb,integer)'::regprocedure
     ]) as f),
  'catalog_rank_lanes and map_rank_lanes: stars only inside Google, no outer Stars factor');

select ok(
  (select bool_and((c.discovery_config #> array['params', 'recipes', k, 'starsExp']) = '2'::jsonb)
     from public.app_config c,
          jsonb_object_keys(c.discovery_config #> '{params,recipes}') as k
    where c.id = 1 and k not in ('pay', 'credits')),
  'every Home and Map lane stores Google Stars exponent 2');

select * from finish();
rollback;
