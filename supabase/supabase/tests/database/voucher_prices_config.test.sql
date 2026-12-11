-- MESITA-5551 — the four voucher prices are configuration. They live on the
-- package row (cashback_defaults): a base per currency (voucher_base_cents)
-- and a multiplier per voucher; price = base × multiplier. The seed is the
-- code's own constants (_shared/wallet/money.ts), so nothing moves until a
-- number is saved; the CHECKs keep the shape the reader (readVoucherPrices,
-- _shared/wallet/cashback.ts) expects; each save is logged; a purchase keeps
-- the price it was opened at.

begin;

create extension if not exists pgtap with schema public;

select plan(24);

-- ━━━ The stored prices: the seed is today's prices ━━━━━━━━━━━━━━━━━━━━━━━━━

select is(
  (select voucher_base_cents from public.cashback_defaults where id),
  '{"mxn": 20000, "usd": 1000, "cad": 1000}'::jsonb,
  'the base is MX$200, US$10, CA$10 (MESITA-6667)');
select is(
  (select (welcome_price_mult, small_price_mult, medium_price_mult, big_price_mult)::text from public.cashback_defaults where id),
  '(1,1,5,10)', 'the multipliers are Welcome ×1, Small ×1, Medium ×5, Big ×10');
select is(
  (select jsonb_object_agg(c.key, jsonb_build_array(
            c.value::int * d.welcome_price_mult, c.value::int * d.small_price_mult,
            c.value::int * d.medium_price_mult, c.value::int * d.big_price_mult))
     from public.cashback_defaults d, jsonb_each_text(d.voucher_base_cents) c where d.id),
  '{"mxn": [20000, 20000, 100000, 200000], "usd": [1000, 1000, 5000, 10000], "cad": [1000, 1000, 5000, 10000]}'::jsonb,
  'base × multiplier is exactly the twelve prices the code seeds');
select is(
  (select array_agg(column_name::text || '=' || column_default order by column_name)
     from information_schema.columns
    where table_schema = 'public' and table_name = 'cashback_defaults' and column_name like '%\_price\_mult'),
  array['big_price_mult=10', 'medium_price_mult=5', 'small_price_mult=1', 'welcome_price_mult=1'],
  'a fresh row seeds the same multipliers');
select is(
  (select trim(both '''' from split_part(column_default, '::', 1))::jsonb from information_schema.columns
    where table_schema = 'public' and table_name = 'cashback_defaults' and column_name = 'voucher_base_cents'),
  '{"mxn": 20000, "usd": 1000, "cad": 1000}'::jsonb,
  'a fresh row seeds the same base');
select ok(
  not exists (select 1 from information_schema.columns
               where table_schema = 'public' and table_name = 'cashback_defaults' and is_nullable = 'YES'
                 and (column_name = 'voucher_base_cents' or column_name like '%\_price\_mult')),
  'no price column is nullable: the reader never meets a hole');

-- ━━━ The reader's door: the service role only ━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━

select ok(
  has_column_privilege('service_role', 'public.cashback_defaults', 'voucher_base_cents', 'SELECT')
  and has_column_privilege('service_role', 'public.cashback_defaults', 'big_price_mult', 'SELECT'),
  'the Edge Functions'' reader (service role) reads the prices');
select ok(
  not has_column_privilege('anon', 'public.cashback_defaults', 'voucher_base_cents', 'SELECT')
  and not has_column_privilege('authenticated', 'public.cashback_defaults', 'voucher_base_cents', 'SELECT')
  and not has_column_privilege('authenticated', 'public.cashback_defaults', 'voucher_base_cents', 'UPDATE'),
  'no client role reads or writes them: clients get prices from Edge Functions');

-- ━━━ A stored purchase keeps its price ━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━

insert into auth.users (id) values ('00000000-0000-4000-8000-0000000a5551');
insert into public.consumers (id) values ('00000000-0000-4000-8000-0000000a5551');
insert into public.places (id, slug, status, content_status, currency, name) values
  ('00000000-0000-4000-8000-000000015551', 'mesita-5551-prices', 'active', 'ready', 'MXN', 'Prices');
insert into public.place_credit_lines (place_id, livemode, request_id, currency, fx_source, local_cents,
                                       fee_min_bps, fee_max_bps, fee_bps, terms_version, text_sha256, status, decided_at)
values ('00000000-0000-4000-8000-000000015551', false, gen_random_uuid(), 'mxn', 'manual', 5000000, 500, 500, 500,
        'legacy-2026-12', (select sha256 from public.credit_terms where version = 'legacy-2026-12'), 'approved', now());
select is(
  public.wallet_open_purchase(
    jsonb_build_object('consumer_id', '00000000-0000-4000-8000-0000000a5551', 'place_id', '00000000-0000-4000-8000-000000015551',
      'amount_cents', 10000, 'currency', 'mxn', 'livemode', false, 'stripe_account_id', 'acct_test_5551',
      'voucher', 'voucher_200', 'bonus_cents', 1000, 'application_fee_cents', 500,
      'request_id', '00000000-0000-4000-8000-0000000b5551', 'pay_source', 'card'),
    '[]'::jsonb, 5000000) ->> 'ok',
  'true', 'a Small opens at the price it was sent (MX$100 here)');

-- ━━━ A save: a new price, no deploy ━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━

select lives_ok(
  $$update public.cashback_defaults
       set voucher_base_cents = '{"mxn": 15000, "usd": 500, "cad": 500}', big_price_mult = 50, updated_by = 'pato@prices'
     where id$$,
  'a new base and a new multiplier save');
select is(
  (select (voucher_base_cents ->> 'mxn')::int * small_price_mult from public.cashback_defaults where id),
  15000, 'Small is MX$150 at the next read');
select is(
  (select (old_row -> 'voucher_base_cents' ->> 'mxn') || '>' || (new_row -> 'voucher_base_cents' ->> 'mxn')
          || ' ' || (old_row ->> 'big_price_mult') || '>' || (new_row ->> 'big_price_mult') || ':' || changed_by
     from public.cashback_defaults_history order by id desc limit 1),
  '20000>15000 10>50:pato@prices', 'the save is logged: the old prices, the new ones and who');
select is(
  (select (amount_cents, bonus_cents, application_fee_cents)::text from public.wallet_purchases
    where request_id = '00000000-0000-4000-8000-0000000b5551'),
  '(10000,1000,500)', 'the purchase opened before the save keeps its own price, bonus and fee');

-- ━━━ The shape the reader expects ━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━

select throws_ok($$update public.cashback_defaults set voucher_base_cents = '[10000]' where id$$, '23514', null,
  'a base that is not an object is refused');
select throws_ok($$update public.cashback_defaults set voucher_base_cents = '{"mxn": 10000, "usd": 500}' where id$$, '23514', null,
  'a base missing a selling currency is refused');
select throws_ok($$update public.cashback_defaults set voucher_base_cents = '{"mxn": 10000, "usd": 500, "cad": 500, "eur": 500}' where id$$, '23514', null,
  'a currency the code does not sell is refused');
select throws_ok($$update public.cashback_defaults set voucher_base_cents = '{"mxn": "10000", "usd": 500, "cad": 500}' where id$$, '23514', null,
  'a base written as text is refused as a CHECK, not a cast error');
select throws_ok($$update public.cashback_defaults set voucher_base_cents = '{"mxn": 10000.5, "usd": 500, "cad": 500}' where id$$, '23514', null,
  'a fraction of a centavo is refused');
select throws_ok($$update public.cashback_defaults set voucher_base_cents = '{"mxn": 99, "usd": 500, "cad": 500}' where id$$, '23514', null,
  'a base under 1.00 is refused');
select throws_ok($$update public.cashback_defaults set voucher_base_cents = '{"mxn": 1000001, "usd": 500, "cad": 500}' where id$$, '23514', null,
  'a base over 10,000.00 is refused');
select throws_ok($$update public.cashback_defaults set welcome_price_mult = 0 where id$$, '23514', null,
  'a multiplier of 0 is refused: no voucher is free');
select throws_ok($$update public.cashback_defaults set big_price_mult = 1001 where id$$, '23514', null,
  'a multiplier over 1000 is refused');
select throws_ok($$update public.cashback_defaults set medium_price_mult = 60 where id$$, '23514', null,
  'Medium dearer than Big is refused');
select throws_ok($$update public.cashback_defaults set small_price_mult = 11 where id$$, '23514', null,
  'Small dearer than Medium is refused');

select * from finish();
rollback;
