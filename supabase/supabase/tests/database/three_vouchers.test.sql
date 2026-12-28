-- MESITA-8092 — three vouchers: Small MX$200 +5%, Medium MX$500 +10%, Big
-- MX$2,000 +20%. The package row and its defaults hold the new numbers, the
-- ladder CHECKs still hold, the guest limit follows Big by itself, and the
-- migration's "Medium starts where Small is" UPDATE turns Medium on only at a
-- place both turn-on guards would let through: a place they would refuse is
-- skipped, so the statement never raises and the migration never aborts.
--
-- The migration ran before any place here existed, so the UPDATE below is
-- the migration's own statement, word for word; three-vouchers.test.ts
-- (functions/_shared/wallet) fails when the two copies differ.

begin;

create extension if not exists pgtap with schema public;

select plan(15);

-- ━━━ The row ━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━

select is(
  (select (small_bonus_bps, medium_bonus_bps, big_bonus_bps)::text from public.cashback_defaults where id),
  '(500,1000,2000)', 'the bonuses: Small +5%, Medium +10%, Big +20%');
select is(
  (select voucher_prices_cents from public.cashback_defaults where id),
  '{"mxn": {"voucher_200": 20000, "voucher_1000": 50000, "voucher_5000": 200000}, "usd": {"voucher_200": 1000, "voucher_1000": 2500, "voucher_5000": 10000}, "cad": {"voucher_200": 1000, "voucher_1000": 2500, "voucher_5000": 10000}}'::jsonb,
  'the prices: MX$200 / MX$500 / MX$2,000 and 10 / 25 / 100 in USD and CAD');
select is(
  (select column_default::text from information_schema.columns
    where table_schema = 'public' and table_name = 'cashback_defaults' and column_name = 'big_bonus_bps'),
  '2000', 'a fresh row seeds Big at +20%');
select is(
  (select (medium_price_mult)::text from public.cashback_defaults where id),
  '5', 'medium_price_mult stays 5: a ladder number that prices nothing');
select throws_ok(
  $$update public.cashback_defaults set voucher_prices_cents = jsonb_set(voucher_prices_cents, '{mxn,voucher_1000}', '250000') where id$$,
  '23514', null, 'the ladder: Medium may not cost more than Big');
select throws_ok(
  $$update public.cashback_defaults set big_bonus_bps = 900 where id$$,
  '23514', null, 'the ladder: Big''s bonus may not sit under Medium''s');
select is(public.guest_credit_limit('mxn'), 2400000::bigint,
  'the guest limit follows Big by itself: 10 Big at MX$2,000 +20% is MX$24,000');

-- ━━━ Medium starts where Small is ━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━

create function pg_temp.p(n integer) returns uuid language sql immutable as $$
  select ('00000000-0000-4000-8000-00000000809' || n)::uuid $$;

insert into auth.users (id) values ('00000000-0000-4000-8000-0000000f8092');
insert into public.places (id, slug, status, content_status, currency, name)
select pg_temp.p(n), 'mesita-8092-probe-' || n, 'active', 'generating', 'MXN', 'Three Vouchers Probe ' || n
  from generate_series(1, 5) n;
-- Every place starts signed and charging, so both guards let a voucher On.
insert into public.loyalty_cards_contracts (place_id, signed_by, signer_role, terms_version, text_sha256)
select pg_temp.p(n), '00000000-0000-4000-8000-0000000f8092', 'owner', 'draft-2026-11', repeat('0', 64)
  from generate_series(1, 5) n;
insert into public.place_payment_accounts (place_id, stripe_account_id, livemode, charges_enabled)
select pg_temp.p(n), 'acct_test_8092_' || n, false, true from generate_series(1, 5) n;
insert into public.place_settings (place_id) select pg_temp.p(n) from generate_series(1, 5) n
on conflict (place_id) do nothing;

-- 1: sells Small. 2: sells Small, its agreement then ended. 3: sells Small,
-- its account then stopped charging. 4: sells only Big. 5: sells Small,
-- Mesita then switched its vouchers off.
update public.place_settings set voucher_200 = true, prepayments = true where place_id in (pg_temp.p(1), pg_temp.p(2), pg_temp.p(3), pg_temp.p(5));
update public.place_settings set voucher_5000 = true, prepayments = true where place_id = pg_temp.p(4);
-- The agreement ends and the switches stay as they were (the re-sign path's
-- own setting), the row the migration must not trip on.
do $$ begin
  perform set_config('mesita.contract_resign', 'on', true);
  update public.loyalty_cards_contracts set ended_at = now(), ended_by = '00000000-0000-4000-8000-0000000f8092', end_reason = 'probe'
   where place_id = pg_temp.p(2);
  perform set_config('mesita.contract_resign', 'off', true);
end $$;
update public.place_payment_accounts set charges_enabled = false where place_id = pg_temp.p(3);
update public.place_settings set admin_vouchers_off = true where place_id = pg_temp.p(5);

select is(
  (select count(*)::int from public.place_settings where place_id in (pg_temp.p(1), pg_temp.p(2), pg_temp.p(3), pg_temp.p(5)) and voucher_200 and not voucher_1000),
  4, 'four places sell Small and not Medium before the statement');
select throws_like(
  format($$update public.place_settings set voucher_1000 = true where place_id = %L$$, pg_temp.p(2)),
  'loyalty_cards_unsigned%', 'the guard itself refuses Medium On where the agreement ended');
select throws_like(
  format($$update public.place_settings set voucher_1000 = true where place_id = %L$$, pg_temp.p(3)),
  'needs_stripe%', 'the guard itself refuses Medium On where the account does not charge');

select lives_ok($migration$
update public.place_settings s
   set voucher_1000 = true
 where s.voucher_200
   and not s.voucher_1000
   and not coalesce(s.admin_vouchers_off, false)
   and not coalesce(s.loyalty_cards, false)
   and exists (
     select 1 from public.loyalty_cards_contracts c
      where c.commerce_account_id = internal.commerce_account_open_id(s.place_id)
        and c.ended_at is null)
   and exists (
     select 1 from public.place_payment_accounts a
      where a.place_id = s.place_id and a.charges_enabled);
$migration$, 'the migration''s statement does not raise with guarded places in the table');

select is((select voucher_1000 from public.place_settings where place_id = pg_temp.p(1)), true,
  'a place that sells Small now sells Medium');
select is(
  (select string_agg(case when voucher_1000 then 'on' else 'off' end, ',' order by place_id)
     from public.place_settings where place_id in (pg_temp.p(2), pg_temp.p(3), pg_temp.p(5))),
  'off,off,off', 'ended agreement, account not charging, switched off by Mesita: each is skipped');
select is((select (voucher_200, voucher_1000, voucher_5000)::text from public.place_settings where place_id = pg_temp.p(4)), '(f,f,t)',
  'a place that sells only Big is untouched');
select is((select voucher_200 from public.place_settings where place_id = pg_temp.p(2)), true,
  'the skipped place keeps its Small switch as it was');

select * from finish();
rollback;
