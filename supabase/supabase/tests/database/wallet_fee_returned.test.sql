-- MESITA-5609 — the fee Mesita records as returned on a refund or a lost
-- dispute is the fee Stripe actually returned.
--
-- On a voucher charge that carried Mesita's fee (fee_collected =
-- 'application_fee', MESITA-5548):
--   · wallet_refund_purchase moves the money on the ledger and leaves
--     fee_refunded_cents alone, whoever made the refund and for a lost dispute;
--   · wallet_fee_returned writes what Stripe says it returned (the
--     ApplicationFee's cumulative amount_refunded, read by the Edge Functions):
--     it only moves up, never past the row's fee, and is replay-safe.
-- So a refund made on the place's own Stripe account and a lost dispute, which
-- return no application fee, record none; Mesita's own refund records its share.
-- A charge that carried no fee (every row while money_config.collect_fee is
-- off) keeps the share rule of wallet_refund_purchase, unchanged.
--
-- Two callers at once are wallet_fee_returned_concurrent.test.sql.

begin;

create extension if not exists pgtap with schema public;

select plan(21);

create function pg_temp.guest(p_n integer) returns uuid language sql as $$
  select ('00000000-0000-4000-8000-00000a0' || p_n::text || '5609')::uuid; $$;
create function pg_temp.buy_id(p_n integer) returns uuid language sql as $$
  select ('00000000-0000-4000-8000-0000c0' || p_n::text || '05609')::uuid; $$;
-- A paid MX$200 voucher with its MX$20 bonus and a MX$10 fee, all available.
create function pg_temp.buy(p_n integer, p_fee_collected text) returns void language plpgsql as $$
begin
  insert into public.wallet_purchases (id, consumer_id, place_id, amount_cents, currency, status, stripe_account_id,
                                       voucher, bonus_cents, application_fee_cents, fee_collected, stripe_checkout_session_id)
  values (pg_temp.buy_id(p_n), pg_temp.guest(p_n), '00000000-0000-4000-8000-000000015609', 20000, 'mxn', 'open',
          'acct_test_5609', 'voucher_200', 2000, 1000, p_fee_collected, 'cs_test_5609_' || p_n);
  perform public.wallet_credit_purchase(pg_temp.buy_id(p_n), 'pi_test_5609_' || p_n,
                                        now() - interval '1 minute', now() - interval '1 minute');
end $$;
-- How a purchase stands: status|refunded|fee returned.
create function pg_temp.stands(p_n integer) returns text language sql as $$
  select concat_ws('|', status, refunded_cents, fee_refunded_cents) from public.wallet_purchases where id = pg_temp.buy_id(p_n); $$;

insert into public.places (id, slug, status, content_status, currency, name) values
  ('00000000-0000-4000-8000-000000015609', 'mesita-5609-probe', 'active', 'generating', 'MXN', 'Fee Probe');
update public.place_google set google_name = 'Fee Probe' where place_id = '00000000-0000-4000-8000-000000015609';
insert into auth.users (id) select pg_temp.guest(g) from generate_series(1, 4) g;
insert into public.consumers (id) select pg_temp.guest(g) from generate_series(1, 4) g on conflict do nothing;

-- Guests 1 to 3 bought with the fee at the charge; guest 4 with none (the switch off).
select pg_temp.buy(1, 'application_fee');
select pg_temp.buy(2, 'application_fee');
select pg_temp.buy(3, 'application_fee');
select pg_temp.buy(4, 'invoice');

-- ━━━ Access ━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━

select ok(
  not has_function_privilege('anon', 'public.wallet_fee_returned(uuid, integer)', 'EXECUTE')
    and not has_function_privilege('authenticated', 'public.wallet_fee_returned(uuid, integer)', 'EXECUTE')
    and has_function_privilege('service_role', 'public.wallet_fee_returned(uuid, integer)', 'EXECUTE')
    and not has_function_privilege('anon', 'public.wallet_refund_purchase(uuid, integer, text)', 'EXECUTE')
    and not has_function_privilege('authenticated', 'public.wallet_refund_purchase(uuid, integer, text)', 'EXECUTE')
    and has_function_privilege('service_role', 'public.wallet_refund_purchase(uuid, integer, text)', 'EXECUTE'),
  'wallet_fee_returned and wallet_refund_purchase are service-role only'
);

-- ━━━ A refund made on the place's Stripe account, outside Mesita ━━━━━━━━━━━
-- Stripe returned no application fee, so the receiver has nothing to write:
-- only the refund RPC runs.

select is(
  public.wallet_refund_purchase(pg_temp.buy_id(1), 5000) ->> 'outcome', 'applied',
  'the place refunds MX$50 of a MX$200 voucher on its own Stripe account: the ledger applies it'
);
select is(pg_temp.stands(1), 'partly_refunded|5000|0',
  'and records no fee as returned: Stripe returned none, Mesita kept it');

select is(
  public.wallet_refund_purchase(pg_temp.buy_id(1), 20000) ->> 'status', 'refunded',
  'the place refunds the rest');
select is(pg_temp.stands(1), 'refunded|20000|0',
  'a purchase refunded in full on the place''s Stripe account still records no fee as returned');

-- ━━━ Mesita's own refund: its share comes back, and Stripe's number is kept ━

select is(
  public.wallet_refund_purchase(pg_temp.buy_id(2), 5000) ->> 'outcome', 'applied',
  'Mesita refunds MX$50 of a MX$200 voucher');
select is(pg_temp.stands(2), 'partly_refunded|5000|0',
  'the refund RPC alone writes no fee on a charge that carried it');
select is(
  public.wallet_fee_returned(pg_temp.buy_id(2), 250) ->> 'outcome', 'recorded',
  'Stripe says MX$2.50 of the fee was returned: recorded');
select is(pg_temp.stands(2), 'partly_refunded|5000|250',
  'the row holds exactly what Stripe returned');

select is(
  public.wallet_fee_returned(pg_temp.buy_id(2), 250) ->> 'outcome', 'already_applied',
  'the same reading again (the receiver after the refund door) changes nothing');
select is(
  public.wallet_fee_returned(pg_temp.buy_id(2), 100) ->> 'outcome', 'already_applied',
  'an older, smaller reading arriving late changes nothing');
select is(pg_temp.stands(2), 'partly_refunded|5000|250', 'the row still holds MX$2.50');

-- ━━━ A lost dispute ━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━
-- The rest of guest 2's charge is disputed and lost: Stripe returns no fee
-- for it, so the reading is still 250.

select is(
  public.wallet_refund_purchase(pg_temp.buy_id(2), 20000, 'dispute_lost') ->> 'status', 'refunded',
  'the remaining MX$150 is lost to a dispute: the ledger takes it back');
select is(pg_temp.stands(2), 'refunded|20000|250',
  'the lost dispute returned no fee: the row keeps the MX$2.50 Stripe returned before it, never the whole fee');

select is(
  public.wallet_refund_purchase(pg_temp.buy_id(3), 20000, 'dispute_lost') ->> 'status', 'refunded',
  'a whole charge lost to a dispute');
select is(pg_temp.stands(3), 'refunded|20000|0', 'records no fee as returned');

-- ━━━ Never past the fee; never a bad amount ━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━

select is(
  (public.wallet_fee_returned(pg_temp.buy_id(3), 5000) ->> 'fee_refunded_cents')::integer, 1000,
  'a reading above the row''s fee is capped at the fee (MX$10)');
select is(
  array[
    public.wallet_fee_returned(pg_temp.buy_id(3), -1) ->> 'code',
    public.wallet_fee_returned(pg_temp.buy_id(3), null) ->> 'code',
    public.wallet_fee_returned('00000000-0000-4000-8000-0000c0905609', 100) ->> 'code'
  ],
  array['bad_amount', 'bad_amount', 'not_found'],
  'a negative or missing amount and an unknown purchase are refused');

-- ━━━ collect_fee off: a charge with no fee at it reads as before ━━━━━━━━━━━

select is(
  public.wallet_refund_purchase(pg_temp.buy_id(4), 15000) ->> 'outcome', 'applied',
  'a refund of MX$150 on a charge that carried no fee');
select is(pg_temp.stands(4), 'partly_refunded|15000|750',
  'records the refunded share of the fee, as before (MESITA-3461)');
select is(
  (public.wallet_fee_returned(pg_temp.buy_id(4), 1000) ->> 'outcome') || '|' || pg_temp.stands(4),
  'no_fee_at_charge|partly_refunded|15000|750',
  'and wallet_fee_returned never writes on such a row');

select * from finish();
rollback;
