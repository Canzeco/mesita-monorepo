-- MESITA-6460 — The Stripe catalog's stored Prices: one row per price key
-- and Stripe mode, only the three platform prices, a real Price id, an
-- amount inside Stripe's floor and cap, US dollars, and Edge Functions only.

begin;

create extension if not exists pgtap with schema public;

select plan(7);

select lives_ok($$insert into public.platform_stripe_prices (price_key, livemode, stripe_product_id, stripe_price_id, unit_amount_cents)
  values ('place_create_cents', false, 'mesita_standard', 'price_test1', 1000)$$, 'a test-mode Price for the add-a-place price stores');
select throws_ok($$insert into public.platform_stripe_prices (price_key, livemode, stripe_product_id, stripe_price_id, unit_amount_cents)
  values ('place_create_cents', false, 'mesita_standard', 'price_test2', 1500)$$, '23505', null, 'one row per key and mode: a save replaces it');
select lives_ok($$insert into public.platform_stripe_prices (price_key, livemode, stripe_product_id, stripe_price_id, unit_amount_cents)
  values ('place_create_cents', true, 'mesita_standard', 'price_live1', 1000)$$, 'live mode has its own row');
select throws_ok($$insert into public.platform_stripe_prices (price_key, livemode, stripe_product_id, stripe_price_id, unit_amount_cents)
  values ('voucher_200', false, 'x', 'price_x', 1000)$$, '23514', null, 'only the three platform prices');
select throws_ok($$insert into public.platform_stripe_prices (price_key, livemode, stripe_product_id, stripe_price_id, unit_amount_cents)
  values ('premier_pro_cents', false, 'mesita_premier_pro', 'prod_x', 10000)$$, '23514', null, 'the id must be a Price id');
select throws_ok($$insert into public.platform_stripe_prices (price_key, livemode, stripe_product_id, stripe_price_id, unit_amount_cents)
  values ('premier_max_cents', false, 'mesita_premier_max', 'price_y', 10)$$, '23514', null, 'an amount under Stripe''s US$0.50 is refused');

select ok(
  (select relrowsecurity from pg_class where oid = 'public.platform_stripe_prices'::regclass)
  and not exists (select 1 from pg_policies where schemaname = 'public' and tablename = 'platform_stripe_prices')
  and not has_table_privilege('anon', 'public.platform_stripe_prices', 'SELECT')
  and not has_table_privilege('authenticated', 'public.platform_stripe_prices', 'SELECT'),
  'EF-only: RLS on, no policy, no client grant');

select * from finish();
rollback;
