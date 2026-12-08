-- MESITA-6354 — Admin › Pricing. The place and Premier prices live in
-- public.platform_prices: one row, three US$ maps by country with a default
-- for every other country; the CHECK is the last word on each map (the save
-- door names the rule first: countryPricesRuleBroken). Every change is
-- logged, and a database reset keeps both tables. The voucher prices are
-- typed per currency on cashback_defaults, and the fee is locked at 5 %.

begin;

create extension if not exists pgtap with schema public;

select plan(14);

select is((select count(*)::int from public.platform_prices), 1, 'one row of platform prices');
select ok((select (premier_pro_cents ? 'default') and (premier_max_cents ? 'default') and (place_create_cents ? 'default') from public.platform_prices),
  'each map has a price for every other country');

select lives_ok($$update public.platform_prices set premier_pro_cents = '{"default": 9900, "MX": 4900}', updated_by = 'pato@probe'$$,
  'a country price saves');
select throws_ok($$update public.platform_prices set premier_pro_cents = '{"MX": 4900}'$$, '23514', null, 'a map without a default is refused');
select throws_ok($$update public.platform_prices set premier_max_cents = '{"default": 99900, "mex": 100}'$$, '23514', null, 'a key that is not a two-letter code is refused');
select throws_ok($$update public.platform_prices set place_create_cents = '{"default": 10}'$$, '23514', null, 'a price under Stripe''s US$0.50 is refused');
select throws_ok($$update public.platform_prices set place_create_cents = '{"default": 100000000}'$$, '23514', null, 'a price over Stripe''s cap is refused');
select throws_ok($$update public.platform_prices set place_create_cents = '{"default": 10.5}'$$, '23514', null, 'a fraction of a cent is refused');

select is(
  (select (new_row #>> '{premier_pro_cents,MX}') || ':' || changed_by from public.platform_prices_history order by id desc limit 1),
  '4900:pato@probe', 'a save writes the old row, the new row and who');

select ok(
  (select relrowsecurity from pg_class where oid = 'public.platform_prices'::regclass)
  and not exists (select 1 from pg_policies where schemaname = 'public' and tablename in ('platform_prices', 'platform_prices_history'))
  and not has_table_privilege('anon', 'public.platform_prices', 'SELECT')
  and not has_table_privilege('authenticated', 'public.platform_prices', 'SELECT')
  and not has_table_privilege('authenticated', 'public.platform_prices_history', 'SELECT'),
  'the prices and their history are EF-only: RLS on, no policy, no client grant');
select is(
  (select count(*)::int from public.admin_reset_preserve where table_name in ('platform_prices', 'platform_prices_history')), 2,
  'a database reset keeps the prices and their history');

select throws_ok($$update public.cashback_defaults set voucher_prices_cents = jsonb_set(voucher_prices_cents, '{mxn,voucher_200}', '20000000') where id$$,
  '23514', null, 'Small may not cost more than Medium');
select throws_ok($$update public.cashback_defaults set voucher_prices_cents = voucher_prices_cents - 'cad' where id$$,
  '23514', null, 'every selling currency keeps its prices');
select throws_ok($$update public.cashback_defaults set voucher_fee_bps = 700 where id$$, '23514', null, 'the fee is 5 %, locked');

select * from finish();

rollback;
