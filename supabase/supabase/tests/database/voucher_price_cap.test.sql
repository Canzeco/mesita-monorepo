-- MESITA-5586 — no voucher price can pass Stripe's charge limit. A price is a
-- currency's base × a voucher's multiplier (cashback_defaults, MESITA-5551);
-- Stripe refuses a charge above 99,999,999 in the smallest unit, so the row
-- refuses any base × multiplier above it. The save door names the rule first
-- (voucherPriceRuleBroken, _shared/wallet/money.ts); this CHECK is the last
-- word, also when two saves meet.

begin;

create extension if not exists pgtap with schema public;

select plan(13);

select ok(
  exists (select 1 from pg_constraint
           where conrelid = 'public.cashback_defaults'::regclass
             and conname = 'cashback_defaults_voucher_price_cap_check' and contype = 'c' and convalidated),
  'the price cap is a validated CHECK on the package row');

-- ━━━ Today's prices pass, unchanged ━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━

select ok(
  (select voucher_base_cents = '{"mxn": 20000, "usd": 1000, "cad": 1000}'::jsonb
          and (welcome_price_mult, small_price_mult, medium_price_mult, big_price_mult) = (1, 1, 5, 10)
     from public.cashback_defaults where id),
  'the seed row holds today''s base and multipliers');
select lives_ok(
  $$update public.cashback_defaults set updated_at = now() where id$$,
  'the seed row passes the cap: its dearest price is MX$2,000 (MESITA-6667)');

-- ━━━ The limit itself: 99,999,999 passes, one step more is refused ━━━━━━━━━

-- 99,999,999 = 729,927 × 137.
select lives_ok(
  $$update public.cashback_defaults
       set voucher_base_cents = '{"mxn": 729927, "usd": 500, "cad": 500}', big_price_mult = 137 where id$$,
  'a price of exactly 99,999,999 saves');
select throws_ok(
  $$update public.cashback_defaults set voucher_base_cents = '{"mxn": 729928, "usd": 500, "cad": 500}' where id$$,
  '23514', null, 'one centavo more on the base is refused: 729,928 × 137 is above the limit');
select throws_ok(
  $$update public.cashback_defaults set big_price_mult = 138 where id$$,
  '23514', null, 'one step more on the multiplier is refused');
select matches(
  (select pg_get_constraintdef(oid) from pg_constraint
    where conrelid = 'public.cashback_defaults'::regclass and conname = 'cashback_defaults_voucher_price_cap_check'),
  '99999999', 'the limit is Stripe''s 99,999,999');

-- ━━━ Every currency and every voucher is under it ━━━━━━━━━━━━━━━━━━━━━━━━━

select lives_ok(
  $$update public.cashback_defaults
       set voucher_base_cents = '{"mxn": 10000, "usd": 500, "cad": 500}', big_price_mult = 100 where id$$,
  'back to the old seed (base MX$100, Big ×100; before MESITA-6667)');
select throws_ok(
  $$update public.cashback_defaults set voucher_base_cents = '{"mxn": 10000, "usd": 1000000, "cad": 500}' where id$$,
  '23514', null, 'a US$ base whose Big would cost 100,000,000 is refused, whatever the other currencies');
select throws_ok(
  $$update public.cashback_defaults set voucher_base_cents = '{"mxn": 10000, "usd": 500, "cad": 1000000}' where id$$,
  '23514', null, 'the same for CA$');
select throws_ok(
  $$update public.cashback_defaults
       set voucher_base_cents = '{"mxn": 200000, "usd": 500, "cad": 500}', welcome_price_mult = 1000 where id$$,
  '23514', null, 'Welcome is under the cap too, though it is outside the size ladder');

-- ━━━ Two saves that meet: each fine on the row it read ━━━━━━━━━━━━━━━━━━━━━
-- One admin raises the base, another raises Big's multiplier. Each number is
-- inside its own range and each save passed the validator against the row it
-- read; the second to land would make a price Stripe refuses.

select lives_ok(
  $$update public.cashback_defaults set voucher_base_cents = '{"mxn": 999999, "usd": 500, "cad": 500}' where id$$,
  'the first save lands: a base of MX$9,999.99 with Big ×100 is 99,999,900');
select throws_ok(
  $$update public.cashback_defaults set big_price_mult = 101 where id$$,
  '23514', 'new row for relation "cashback_defaults" violates check constraint "cashback_defaults_voucher_price_cap_check"',
  'the second save is refused by the row, by the cap''s own name (the save door answers invalid_prices)');

select * from finish();
rollback;
