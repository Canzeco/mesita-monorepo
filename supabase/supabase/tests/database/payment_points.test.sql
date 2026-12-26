-- MESITA-7373 (MESITA-6911 before it) — commerce points are 0 to 4 (Pay Bill
-- on, the Small voucher on sale, the Big voucher on sale, Bids on), and
-- Commerce = 1 + Commerce Factor × points (MESITA-7448) in catalog_rank_lanes and
-- map_rank_lanes. The last block gives place 4 Pay Bill.
--
-- Four fixture places on one line north of the point, the same in everything
-- but distance and what they sell: 1 sells nothing (at the point), 2 the
-- Small voucher, 3 Small and Big, 4 Small, Big and Bids (a live Stripe account
-- that charges; the others' accounts are test mode). Only the fixture's ids
-- are read from each answer, so no other place is touched.

begin;

create extension if not exists pgtap with schema public;

select plan(18);

insert into auth.users (id) values ('00000000-0000-4000-8000-0000000f6911');
insert into public.consumers (id) values ('00000000-0000-4000-8000-0000000f6911');
insert into public.places (id, slug, status, content_status, currency, name) values
  ('00000000-0000-4000-8000-000000691101', 'mesita-6911-1', 'active', 'ready', 'MXN', 'Points 1'),
  ('00000000-0000-4000-8000-000000691102', 'mesita-6911-2', 'active', 'ready', 'MXN', 'Points 2'),
  ('00000000-0000-4000-8000-000000691103', 'mesita-6911-3', 'active', 'ready', 'MXN', 'Points 3'),
  ('00000000-0000-4000-8000-000000691104', 'mesita-6911-4', 'active', 'ready', 'MXN', 'Points 4');
update public.places p
   set family_keys = array['tacos'], lng = -100.30, business_status = 'OPERATIONAL',
       lat = 25.670 + 0.001 * (right(p.id::text, 1)::int - 1)
 where p.id::text like '00000000-0000-4000-8000-0000006911%';
update public.place_google set google_name = 'Points', google_stars_overall = 4.5, google_review_count = 1000
 where place_id::text like '00000000-0000-4000-8000-0000006911%';
update public.place_enrichment set enrichment_sources = '{}'::jsonb
 where place_id::text like '00000000-0000-4000-8000-0000006911%';

-- Signed and charging, so the owner's voucher switches may be on. Only
-- place 4's account is live.
insert into public.loyalty_cards_contracts (place_id, signed_by, signer_role, terms_version, text_sha256)
select p.id, '00000000-0000-4000-8000-0000000f6911', 'owner', 'draft-2026-11', repeat('0', 64)
  from public.places p
 where p.id::text like '00000000-0000-4000-8000-0000006911%' and right(p.id::text, 1) <> '1';
insert into public.place_payment_accounts (place_id, stripe_account_id, livemode, charges_enabled) values
  ('00000000-0000-4000-8000-000000691102', 'acct_test_691102', false, true),
  ('00000000-0000-4000-8000-000000691103', 'acct_test_691103', false, true),
  ('00000000-0000-4000-8000-000000691104', 'acct_live_691104', true, true);
update public.place_settings set voucher_200 = true, prepayments = true
 where place_id = '00000000-0000-4000-8000-000000691102';
update public.place_settings set voucher_200 = true, voucher_5000 = true, prepayments = true
 where place_id in ('00000000-0000-4000-8000-000000691103', '00000000-0000-4000-8000-000000691104');
update public.place_settings set bids = true
 where place_id::text like '00000000-0000-4000-8000-0000006911%';
-- The launch flag starts off, whatever the row holds.
update public.app_config set feature_flags = coalesce(feature_flags, '{}'::jsonb) || '{"bids": false}'::jsonb where id = 1;

-- The fixture's ids of one lane, as their digits, in order.
create or replace function pg_temp.digits(p jsonb)
returns text language sql as $$
  select coalesce(string_agg(right(e #>> '{}', 1), '' order by o), '')
    from jsonb_array_elements(p) with ordinality as t(e, o)
   where (e #>> '{}') like '00000000-0000-4000-8000-0000006911%'
$$;

-- Home's rank from the point, both lanes with the Commerce Factor p_factor.
create or replace function pg_temp.lanes(p_factor double precision)
returns jsonb language sql as $$
  select public.catalog_rank_lanes(
    p_lat => 25.670, p_lng => -100.30, p_families => array[]::text[], p_known_families => array['tacos'], p_require_active => false,
    p_config => jsonb_build_object(
      'organic', jsonb_build_object('halfKm', 1, 'distanceExp', 2, 'googleExp', 0.5, 'premierExp', 0, 'commerceFactor', p_factor),
      'ad', jsonb_build_object('halfKm', 1, 'distanceExp', 2, 'googleExp', 0.5, 'premierExp', 0, 'commerceFactor', p_factor),
      'premier1', 2,
      'premier2', 3))
$$;

-- ━━━ The count ━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━

select has_function('public', 'place_commerce_points', array['boolean', 'boolean', 'boolean', 'boolean'],
  'place_commerce_points takes (p_pay_bill, p_small, p_big, p_bids)');
select hasnt_function('public', 'place_payment_points', 'place_payment_points, the count of three, is gone');

select ok(
  has_function_privilege('service_role', 'public.place_commerce_points(boolean, boolean, boolean, boolean)', 'execute')
  and not has_function_privilege('anon', 'public.place_commerce_points(boolean, boolean, boolean, boolean)', 'execute')
  and not has_function_privilege('authenticated', 'public.place_commerce_points(boolean, boolean, boolean, boolean)', 'execute'),
  'service role only');

select is(
  array[
    public.place_commerce_points(false, false, false, false),
    public.place_commerce_points(true, false, false, false),
    public.place_commerce_points(false, true, false, false),
    public.place_commerce_points(false, true, true, false),
    public.place_commerce_points(false, true, true, true),
    public.place_commerce_points(true, true, true, true),
    public.place_commerce_points(null, null, null, null)],
  array[0, 1, 1, 2, 3, 4, 0],
  'one point each for Pay Bill, Small, Big and Bids: 0 to 4; a null is not offered');

select ok(
  (select bool_and(position('place_commerce_points' in p.prosrc) > 0
                   and position('place_payment_points' in p.prosrc) = 0
                   and position('ps.admin_pay_off' in p.prosrc) > 0
                   and position('place_vouchers_on' in p.prosrc) = 0
                   and position('commerce_factor * x.offer_points' in p.prosrc) > 0)
          and count(*) = 2
     from pg_proc p
    where p.pronamespace = 'public'::regnamespace and p.proname in ('catalog_rank_lanes', 'map_rank_lanes')),
  'both ranks count commerce points, Pay Bill among them, and score 1 + factor × points');

-- ━━━ Home and the Map send 0: nothing moves ━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━

select is(pg_temp.digits(pg_temp.lanes(0) -> 'ids') || ':' || pg_temp.digits(pg_temp.lanes(0) -> 'inorganic'), '1234:1234',
  'Commerce Factor 0: distance alone orders both lanes, whatever a place sells');

-- ━━━ The factor lifts the place that sells more ━━━━━━━━━━━━━━━━━━━━━━━━━━

select is(pg_temp.digits(pg_temp.lanes(10) -> 'ids'), '3421',
  'flag off: Bids earn nothing, so 3 and 4 both have 2 points and the nearer leads; then 1 point, then none');

update public.app_config set feature_flags = feature_flags || '{"bids": true}'::jsonb where id = 1;

select is(pg_temp.digits(pg_temp.lanes(10) -> 'ids'), '4321',
  'flag on: Small + Big + Bids is 3 points and leads; 2, 1 and 0 points follow');
select is(pg_temp.digits(pg_temp.lanes(10) -> 'inorganic'), '4321',
  'the Inorganic lane the same');
select is(pg_temp.digits(pg_temp.lanes(0.03) -> 'ids'), '2314',
  'a low factor lifts less: 330 m of distance costs the 3-point place more than its points give');

-- ━━━ What "on" means ━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━

update public.place_settings set bids = false where place_id = '00000000-0000-4000-8000-000000691104';
select is(pg_temp.digits(pg_temp.lanes(10) -> 'ids'), '3421',
  'the place''s own Bids switch off: no point');
update public.place_settings set bids = true where place_id = '00000000-0000-4000-8000-000000691104';

update public.place_payment_accounts set charges_enabled = false where place_id = '00000000-0000-4000-8000-000000691104';
select is(pg_temp.digits(pg_temp.lanes(10) -> 'ids'), '3421',
  'Bids at a place whose Stripe account cannot charge: no point (place 3''s test-mode account never earned one)');
update public.place_payment_accounts set charges_enabled = true where place_id = '00000000-0000-4000-8000-000000691104';

update public.place_settings set admin_vouchers_off = true where place_id = '00000000-0000-4000-8000-000000691103';
select is(pg_temp.digits(pg_temp.lanes(10) -> 'ids'), '4213',
  'Mesita switched place 3''s vouchers off: 0 points, behind the nearer place that sells nothing');
update public.place_settings set admin_vouchers_off = false where place_id = '00000000-0000-4000-8000-000000691103';

-- ━━━ The Map's rank reads the same points ━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━

select is(
  pg_temp.digits(public.map_rank_lanes(
    p_lat => 25.670, p_lng => -100.30, p_radius_km => 5,
    p_south => 25.60, p_north => 25.75, p_west => -100.40, p_east => -100.20,
    p_families => array[]::text[], p_known_families => array['tacos'], p_require_active => false,
    p_config => jsonb_build_object(
      'organic', jsonb_build_object('googleExp', 0.5, 'premierExp', 0, 'commerceFactor', 10),
      'ad', jsonb_build_object('googleExp', 0.5, 'premierExp', 0, 'commerceFactor', 10),
      'premier1', 2,
      'premier2', 3),
    p_limit => 1000) -> 'ids'),
  '4321',
  'map_rank_lanes: no Proximity, so the points alone order the four');

-- ━━━ Pay Bill earns a point ━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━

-- Bids off again, so 3 and 4 tie on 2 points and the nearer, 3, leads.
update public.app_config set feature_flags = feature_flags || '{"bids": false}'::jsonb where id = 1;

-- Place 4's open Commerce account takes a live credit line its owner accepts.
create or replace function pg_temp.line(p_place uuid) returns jsonb language plpgsql as $$
declare
  v_line uuid;
begin
  insert into public.place_credit_lines (place_id, livemode, request_id, usd_cents, currency, fx_rate, fx_date,
                                         fx_source, local_cents, fee_min_bps, fee_max_bps, fee_bps,
                                         terms_version, text_sha256, status, signed_at)
  values (p_place, true, gen_random_uuid(), 100000, 'mxn', 18, current_date, 'ecb', 1000000, 200, 1000, 500,
          'credit-2026-12', (select sha256 from public.credit_terms where version = 'credit-2026-12'),
          'pending', now() - interval '1 day')
  returning id into v_line;
  perform public.admin_decide_credit_line(v_line, 'approve', null, '00000000-0000-4000-8000-0000000f6911', 'standard');
  return public.place_credit_line_accept(v_line, p_place, true, 18, current_date, 'ecb', 1000000,
                                         'credit-2026-12-2', '00000000-0000-4000-8000-0000000f6911', null, null, null);
end
$$;
select is(pg_temp.line('00000000-0000-4000-8000-000000691104') ->> 'ok', 'true',
  'place 4''s owner accepts a live credit line: its Commerce account is active');

select is(pg_temp.digits(pg_temp.lanes(10) -> 'ids'), '4321',
  'Pay Bill on at place 4 is a third point: it leads place 3, which has two');

update public.place_settings set admin_pay_off = true where place_id = '00000000-0000-4000-8000-000000691104';
select is(pg_temp.digits(pg_temp.lanes(10) -> 'ids'), '3421',
  'Mesita switched place 4''s Pay Bill off: no point');
update public.place_settings set admin_pay_off = false where place_id = '00000000-0000-4000-8000-000000691104';

update public.place_settings set cash_payments = false where place_id = '00000000-0000-4000-8000-000000691104';
select is(pg_temp.digits(pg_temp.lanes(10) -> 'ids'), '4321',
  'MESITA-7661: the owner has no Pay Bill switch, so a stored Off costs no point');

select * from finish();
rollback;
