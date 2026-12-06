-- MESITA-6205 (money): a refund of a purchase that never put credit on the
-- ledger takes none of the guest's other credit; a payment that arrives late
-- on a given-up purchase is credited; the nightly check lists a ledger row
-- with no guest and credit on a purchase never paid; premier_add_days refuses
-- source 'code'.

begin;

create extension if not exists pgtap with schema public;

select plan(15);

create function pg_temp.guest() returns uuid language sql as $$ select '00000000-0000-4000-8000-0000000a6205'::uuid $$;
create function pg_temp.place() returns uuid language sql as $$ select '00000000-0000-4000-8000-000000006205'::uuid $$;
create function pg_temp.pid(p_n integer) returns uuid language sql as $$
  select ('00000000-0000-4000-8000-00000000' || lpad(p_n::text, 2, '0') || '6205')::uuid $$;

insert into auth.users (id) values (pg_temp.guest());
insert into public.consumers (id) values (pg_temp.guest());
insert into public.places (id, slug, status, content_status, currency, name) values
  (pg_temp.place(), 'mesita-6205-probe', 'active', 'generating', 'MXN', 'Refund Probe');
update public.place_google set google_name = 'Refund Probe' where place_id = pg_temp.place();

-- 1: credited normally, MX$1,000 + MX$150 bonus, spendable now: the guest's other credit.
insert into public.wallet_purchases (id, consumer_id, place_id, amount_cents, currency, status, stripe_account_id,
                                     voucher, bonus_cents, application_fee_cents, stripe_checkout_session_id)
values (pg_temp.pid(1), pg_temp.guest(), pg_temp.place(), 100000, 'mxn', 'open', 'acct_test_6205',
        'voucher_1000', 15000, 5000, 'cs_test_6205_1');
select public.wallet_credit_purchase(pg_temp.pid(1), 'pi_test_6205_1', now() - interval '1 minute', now() - interval '1 minute');

-- 2, 3, 4: given up (needs_review, never paid).
insert into public.wallet_purchases (id, consumer_id, place_id, amount_cents, currency, status, stripe_account_id,
                                     voucher, bonus_cents, application_fee_cents, stripe_checkout_session_id)
select pg_temp.pid(n), pg_temp.guest(), pg_temp.place(), 20000, 'mxn', 'needs_review', 'acct_test_6205',
       'voucher_200', 2000, 1000, 'cs_test_6205_' || n
  from generate_series(2, 4) n;

-- ━━━ A refund of a never-credited purchase ━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━

select is(
  (select public.wallet_refund_purchase(pg_temp.pid(2), 20000) ->> 'outcome'), 'applied',
  'the full refund of a given-up purchase is applied');
select is(
  (select (status || '|' || refunded_cents || '|' || uncovered_cents || '|' || (paid_at is not null)::text)
     from public.wallet_purchases where id = pg_temp.pid(2)),
  'refunded|20000|0|true',
  'it is recorded as refunded, with nothing uncovered');
select is(
  (select count(*)::integer from public.wallet_entries where purchase_id = pg_temp.pid(2)), 0,
  'and it wrote nothing to the ledger');
select is(
  (select sum(amount_cents)::integer from public.wallet_entries where consumer_id = pg_temp.guest()), 115000,
  'the guest''s other credit at the place is untouched');
select is(
  (select public.wallet_credit_purchase(pg_temp.pid(2), 'pi_test_6205_2') ->> 'outcome'), 'already_paid',
  'a late payment on a refunded purchase credits nothing');

select is(
  (select public.wallet_refund_purchase(pg_temp.pid(3), 5000) ->> 'status'), 'partly_refunded',
  'a partial refund of a given-up purchase is partly_refunded');
select is(
  (select uncovered_cents from public.wallet_purchases where id = pg_temp.pid(3)), 0,
  'with nothing uncovered');

-- The credited purchase still reverses its own credit.
select is(
  (select public.wallet_refund_purchase(pg_temp.pid(1), 100000) ->> 'reversed_cents')::integer, 115000,
  'a credited purchase''s refund still reverses its credit');

-- ━━━ A payment that arrives late ━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━

select is(
  (select public.wallet_credit_purchase(pg_temp.pid(4), 'pi_test_6205_4') ->> 'outcome'), 'credited',
  'a late payment on a given-up purchase is credited');
select is(
  (select status || '|' || (paid_at is not null)::text from public.wallet_purchases where id = pg_temp.pid(4)),
  'paid|true', 'and the purchase reads paid');
select is(
  (select sum(amount_cents)::integer from public.wallet_entries where purchase_id = pg_temp.pid(4)), 22000,
  'with its price and bonus on the ledger');
select is(
  (select public.wallet_credit_purchase(pg_temp.pid(4), 'pi_test_6205_4') ->> 'outcome'), 'already_paid',
  'a second late payment answers already_paid');

-- ━━━ The nightly check ━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━

-- A ledger row whose guest is gone (consumer_id null) no longer stops the check.
-- Credit on a purchase that was never paid.
insert into public.wallet_purchases (id, consumer_id, place_id, amount_cents, currency, status, stripe_account_id,
                                     voucher, bonus_cents, application_fee_cents, stripe_checkout_session_id)
values (pg_temp.pid(5), pg_temp.guest(), pg_temp.place(), 20000, 'mxn', 'failed', 'acct_test_6205',
        'voucher_200', 0, 1000, 'cs_test_6205_5');
insert into public.wallet_entries (consumer_id, place_id, kind, amount_cents, currency, livemode, available_at, purchase_id)
values (pg_temp.guest(), pg_temp.place(), 'voucher', 20000, 'mxn', false, now(), pg_temp.pid(5));
insert into public.wallet_entries (consumer_id, place_id, kind, amount_cents, currency, livemode, available_at, purchase_id)
values (null, pg_temp.place(), 'reversal', -100, 'mxn', false, now(), pg_temp.pid(5));

create temp table run as select * from public.wallet_reconcile_run();

select ok((select bool_and(run_ok) from run), 'every check ran without an error, a ledger row with no guest included');
select ok(
  exists (select 1 from public.wallet_reconcile_findings
           where check_key = 'credit_on_unpaid_purchase' and subject_id = pg_temp.pid(5)),
  'credit on a purchase never paid is found');

select throws_ok(
  format('select public.premier_add_days(%L, 1::smallint, 30, ''code'', ''x'', ''r6205'')', gen_random_uuid()),
  'P0001', null, 'premier_add_days refuses source code');

select * from finish();
rollback;
