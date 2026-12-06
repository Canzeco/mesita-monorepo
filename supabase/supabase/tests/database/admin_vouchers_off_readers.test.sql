-- MESITA-5647 — a place Mesita switched off (place_settings.admin_vouchers_off)
-- earns no voucher ranking points (catalog_rank_lanes offer_points) and does
-- not read as selling credits (place_credit_limit_tier credits_on), whatever
-- the owner's switches say; clearing the switch restores both with no other
-- write. Both read one expression, place_vouchers_on.
--
-- Two fixture places, 1 and 2, the same in everything but distance: 1 is at
-- the point, 2 about 110 m away. Both sell one voucher.

begin;

create extension if not exists pgtap with schema public;

select plan(13);

insert into auth.users (id) values ('00000000-0000-4000-8000-0000000f5647');
insert into public.places (id, slug, status, content_status, currency, name) values
  ('00000000-0000-4000-8000-000000564701', 'mesita-5647-1', 'active', 'ready', 'MXN', 'Switched 1'),
  ('00000000-0000-4000-8000-000000564702', 'mesita-5647-2', 'active', 'ready', 'MXN', 'Switched 2');
update public.places set family_keys = array['tacos'], lat = 25.670, lng = -100.30, business_status = 'OPERATIONAL'
 where id = '00000000-0000-4000-8000-000000564701';
update public.places set family_keys = array['tacos'], lat = 25.671, lng = -100.30, business_status = 'OPERATIONAL'
 where id = '00000000-0000-4000-8000-000000564702';
update public.place_google set google_name = 'Switched', google_stars_overall = 4.5, google_review_count = 1000
 where place_id in ('00000000-0000-4000-8000-000000564701', '00000000-0000-4000-8000-000000564702');
update public.place_enrichment set enrichment_sources = '{}'::jsonb
 where place_id in ('00000000-0000-4000-8000-000000564701', '00000000-0000-4000-8000-000000564702');
-- The seed's places leave the ranked set, so the lanes are the fixture's own.
update public.places set content_status = 'generating'
 where id::text not like '00000000-0000-4000-8000-0000005647%';

-- Signed and charging, so the owner's voucher switches may be on.
-- The signer is a foreign key to auth.users (MESITA-6196).
insert into auth.users (id) values ('00000000-0000-4000-8000-0000000f5647') on conflict (id) do nothing;
insert into public.loyalty_cards_contracts (place_id, signed_by, signer_role, terms_version, text_sha256) values
  ('00000000-0000-4000-8000-000000564701', '00000000-0000-4000-8000-0000000f5647', 'owner', 'draft-2026-11', repeat('0', 64)),
  ('00000000-0000-4000-8000-000000564702', '00000000-0000-4000-8000-0000000f5647', 'owner', 'draft-2026-11', repeat('0', 64));
insert into public.place_payment_accounts (place_id, stripe_account_id, livemode, charges_enabled) values
  ('00000000-0000-4000-8000-000000564701', 'acct_test_564701', false, true),
  ('00000000-0000-4000-8000-000000564702', 'acct_test_564702', false, true);
update public.place_settings set voucher_200 = true, prepayments = true
 where place_id in ('00000000-0000-4000-8000-000000564701', '00000000-0000-4000-8000-000000564702');

-- Both lanes with the Offers exponent p_offers_exp.
create or replace function pg_temp.lanes(p_offers_exp double precision)
returns jsonb language sql as $$
  select public.catalog_rank_lanes(
    p_lat => 25.670, p_lng => -100.30, p_families => array[]::text[], p_known_families => array['tacos'], p_require_active => false,
    p_config => jsonb_build_object(
      'organic', jsonb_build_object('halfKm', 1, 'distanceExp', 2, 'googleExp', 0.5, 'premierExp', 0, 'offersExp', p_offers_exp),
      'ad', jsonb_build_object('halfKm', 1, 'distanceExp', 2, 'googleExp', 0.5, 'premierExp', 0, 'offersExp', p_offers_exp),
      'premier1', 2,
      'premier2', 3))
$$;

-- Ids as their fixture digits, in order.
create or replace function pg_temp.digits(p jsonb)
returns text language sql as $$
  select coalesce(string_agg(right(e #>> '{}', 1), '' order by o), '')
    from jsonb_array_elements(p) with ordinality as t(e, o)
$$;

-- ━━━ The one expression ━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━

select has_function('public', 'place_vouchers_on',
  array['boolean', 'boolean', 'boolean', 'boolean', 'boolean'],
  'place_vouchers_on takes (p_admin_off, p_welcome, p_200, p_1000, p_5000)');

select ok(
  has_function_privilege('service_role', 'public.place_vouchers_on(boolean, boolean, boolean, boolean, boolean)', 'execute')
  and not has_function_privilege('anon', 'public.place_vouchers_on(boolean, boolean, boolean, boolean, boolean)', 'execute')
  and not has_function_privilege('authenticated', 'public.place_vouchers_on(boolean, boolean, boolean, boolean, boolean)', 'execute'),
  'service role only');

select is(
  array[
    public.place_vouchers_on(false, true, true, true, true),
    public.place_vouchers_on(false, false, true, false, true),
    public.place_vouchers_on(null, true, null, null, null),
    public.place_vouchers_on(false, false, false, false, false),
    public.place_vouchers_on(null, null, null, null, null),
    public.place_vouchers_on(true, true, true, true, true)],
  array[4, 2, 1, 0, 0, 0],
  'it counts the owner''s voucher switches that are on, and reads 0 while Mesita''s switch is set');

-- ━━━ The owner's switches alone ━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━

select is(pg_temp.digits(pg_temp.lanes(1) -> 'ids') || ':' || pg_temp.digits(pg_temp.lanes(1) -> 'inorganic'), '12:12',
  'both sell a voucher: the nearer place leads both lanes');
select is(
  public.place_credit_limit_tier('00000000-0000-4000-8000-000000564701', false) ->> 'tier', 'stripe',
  'a charging place with a voucher on reads as selling credits');

-- ━━━ Mesita switches place 1 off ━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━

-- The write admin-place-offers-set makes: the admin switch only.
update public.place_settings set admin_vouchers_off = true
 where place_id = '00000000-0000-4000-8000-000000564701';

select is(pg_temp.digits(pg_temp.lanes(1) -> 'ids'), '21',
  'Organic: the place Mesita switched off has no offer points, scores 0 and falls behind');
select is(pg_temp.digits(pg_temp.lanes(1) -> 'inorganic'), '21',
  'Inorganic: the same');
select is(pg_temp.digits(pg_temp.lanes(0) -> 'ids'), '12',
  'with the Offers exponent at 0 the switch moves nothing in the ranking');
select is(
  public.place_credit_limit_tier('00000000-0000-4000-8000-000000564701', false) - 'currency' - 'next',
  jsonb_build_object('limit_cents', 0, 'tier', 'none'),
  'credits_on is false: the place reads as selling no credits');
select is(
  (select array[voucher_200, prepayments] from public.place_settings
    where place_id = '00000000-0000-4000-8000-000000564701'),
  array[true, true],
  'whatever the owner''s switches say: they are still on');
select is(
  public.place_credit_limit_tier('00000000-0000-4000-8000-000000564702', false) ->> 'tier', 'stripe',
  'the other place is untouched');

-- ━━━ Mesita clears the switch ━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━

update public.place_settings set admin_vouchers_off = false
 where place_id = '00000000-0000-4000-8000-000000564701';

select is(pg_temp.digits(pg_temp.lanes(1) -> 'ids') || ':' || pg_temp.digits(pg_temp.lanes(1) -> 'inorganic'), '12:12',
  'clearing the switch restores the ranking points with no other write');
select is(
  public.place_credit_limit_tier('00000000-0000-4000-8000-000000564701', false) ->> 'tier', 'stripe',
  'and credits_on');

select * from finish();
rollback;
