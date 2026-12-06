-- MESITA-5145 — the Prepay-only MVP. Cashback is off at every place and the
-- guard keeps it off (cashback_off: first, the contract checks after it);
-- what a guest paid for a voucher is spendable at once and its bonus lands 3
-- hours later, also when a caller leaves the bonus time out; a refund
-- reverses each part on its own, each with its own cap, so Available never
-- dips below zero at any moment; a settled Prepay applies to the open bill at
-- once; a frozen Cashback still earns; wallet_purchases.origin is stored.

begin;

create extension if not exists pgtap with schema public;

select plan(29);

insert into auth.users (id) values
  ('00000000-0000-4000-8000-0000000a5145'),
  ('00000000-0000-4000-8000-0000000b5145'),
  ('00000000-0000-4000-8000-0000000c5145'),
  ('00000000-0000-4000-8000-0000000f5145');
insert into public.consumers (id) values
  ('00000000-0000-4000-8000-0000000a5145'),
  ('00000000-0000-4000-8000-0000000b5145'),
  ('00000000-0000-4000-8000-0000000c5145');
insert into public.places (id, slug, status, content_status, currency, name) values
  ('00000000-0000-4000-8000-000000015145', 'mesita-5145-probe', 'active', 'generating', 'MXN', 'Prepay Probe'),
  ('00000000-0000-4000-8000-000000025145', 'mesita-5145-unsigned', 'active', 'generating', 'MXN', 'Unsigned Probe');
update public.place_google set google_name = 'Prepay Probe' where place_id = '00000000-0000-4000-8000-000000015145';
update public.place_google set google_name = 'Unsigned Probe' where place_id = '00000000-0000-4000-8000-000000025145';
-- The first place is signed and charging: everything Cashback needed before.
-- The signer is a foreign key to auth.users (MESITA-6196).
insert into auth.users (id) values ('00000000-0000-4000-8000-0000000f5145') on conflict (id) do nothing;
insert into public.loyalty_cards_contracts (place_id, signed_by, signer_role, terms_version, text_sha256)
values ('00000000-0000-4000-8000-000000015145', '00000000-0000-4000-8000-0000000f5145', 'owner', 'draft-2026-11', repeat('0', 64));
insert into public.place_payment_accounts (place_id, stripe_account_id, livemode, charges_enabled)
values ('00000000-0000-4000-8000-000000015145', 'acct_test_5145', false, true);

-- ━━━ Cashback off ━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━

select is((select count(*)::int from public.place_settings where loyalty_cards), 0,
  'after the migration no place has Cashback on');
select throws_ok(
  $$insert into public.place_settings (place_id, loyalty_cards) values ('00000000-0000-4000-8000-000000025145', true)$$,
  '23514', 'cashback_off: Cashback is off in the MVP',
  'turning Cashback on raises cashback_off: before any contract error (an unsigned place)');
select throws_ok(
  $$insert into public.place_settings (place_id, loyalty_cards) values ('00000000-0000-4000-8000-000000015145', true)$$,
  '23514', 'cashback_off: Cashback is off in the MVP',
  'a signed, charging place is refused the same way');
select throws_like(
  $$insert into public.place_settings (place_id, voucher_200, prepayments) values ('00000000-0000-4000-8000-000000025145', true, true)$$,
  'loyalty_cards_unsigned%', 'the contract errors still fire for vouchers');
update public.place_settings set voucher_200 = true, voucher_1000 = true, prepayments = true
 where place_id = '00000000-0000-4000-8000-000000015145';
select is(
  (select (q ->> 'cashback_bps') || ':' || (q ->> 'cashback_cents')
     from public.pay_bill_quote('00000000-0000-4000-8000-0000000c5145', '00000000-0000-4000-8000-000000015145', 'mxn', false, 50000, 0) q),
  '0:0', 'pay_bill_quote offers no cashback at a signed, charging place with vouchers on');
select lives_ok(
  $$update public.cashback_defaults set returning_bps = returning_bps, updated_by = 'probe' where id$$,
  'the cashback_defaults row is untouched and still passes its CHECKs');
select is((select returning_bps from public.cashback_defaults where id), 500, 'its rate stays 5% (never 0: the switch is the off)');

-- A bill accepted before the switch keeps its frozen rate.
-- A bill accepted with its frozen rate, paid at p_at by the one transition
-- that pays (pay_bill_pay, MESITA-5452): p_cash is what the guest paid outside,
-- tip included; the rest of the bill was credit.
create function pg_temp.paid_bill(p_id uuid, p_place uuid, p_consumer uuid, p_bill integer, p_tip integer,
    p_cash integer, p_bps integer, p_at timestamptz default now()) returns jsonb language plpgsql as $$
begin
  insert into public.pay_bills (id, consumer_id, place_id, livemode, currency, status, version, bill_cents, tip_cents, quote,
                                staff_key_hash, deadline_at, expires_at, tender, credit_cents, cash_cents, card_cents,
                                held_at, cashback_line, cashback_bps)
  values (p_id, p_consumer, p_place, false, 'mxn', 'accepted', 1, p_bill, p_tip, '{}'::jsonb, repeat('d', 64),
          p_at + interval '10 minutes', p_at + interval '10 minutes', case when p_cash > 0 then 'cash' else 'credits' end,
          p_bill + p_tip - p_cash, p_cash, 0, p_at, 'returning', p_bps);
  return public.pay_bill_pay(p_id, p_at);
end $$;

select pg_temp.paid_bill('00000000-0000-4000-8000-0000000e5145', '00000000-0000-4000-8000-000000015145',
  '00000000-0000-4000-8000-0000000c5145', 10000, 0, 10000, 500);
select is((select amount_cents from public.wallet_entries where bill_id = '00000000-0000-4000-8000-0000000e5145' and kind = 'cashback'),
  500, 'a bill accepted earlier with a frozen rate still gets its grant');

-- ━━━ wallet_credit_purchase: paid now, bonus in 3 hours ━━━━━━━━━━━━━━━━━━━━━

select hasnt_function('public', 'wallet_credit_purchase', array['uuid', 'text', 'timestamp with time zone'],
  'the 3-argument wallet_credit_purchase is dropped (no overload)');
select has_function('public', 'wallet_credit_purchase', array['uuid', 'text', 'timestamp with time zone', 'timestamp with time zone'],
  'the 4-argument one takes the bonus time');
select ok(
  not has_function_privilege('anon', 'public.wallet_credit_purchase(uuid, text, timestamptz, timestamptz)', 'EXECUTE')
  and not has_function_privilege('authenticated', 'public.wallet_credit_purchase(uuid, text, timestamptz, timestamptz)', 'EXECUTE')
  and has_function_privilege('service_role', 'public.wallet_credit_purchase(uuid, text, timestamptz, timestamptz)', 'EXECUTE'),
  'anon and authenticated have no EXECUTE on the new signature; the service role does');

-- Guest A buys Medium: MX$1,000 + MX$150, from the Pay Bill offer.
insert into public.wallet_purchases (id, consumer_id, place_id, amount_cents, currency, status, stripe_account_id,
                                     voucher, bonus_cents, application_fee_cents, stripe_checkout_session_id, origin)
values ('00000000-0000-4000-8000-0000000d5145', '00000000-0000-4000-8000-0000000a5145', '00000000-0000-4000-8000-000000015145',
        100000, 'mxn', 'open', 'acct_test_5145', 'voucher_1000', 15000, 5000, 'cs_test_5145a', 'pay_bill');
select is(
  public.wallet_credit_purchase('00000000-0000-4000-8000-0000000d5145', 'pi_test_5145a', null) ->> 'outcome',
  'credited', 'a 3-argument call (an old Edge Function during the deploy) still works');
select is(
  (select string_agg(kind || '@' || case when available_at = now() then 'now'
                                        when available_at = now() + interval '3 hours' then '3h' else available_at::text end,
                     ',' order by kind)
     from public.wallet_entries where purchase_id = '00000000-0000-4000-8000-0000000d5145'),
  'bonus@3h,voucher@now', 'the paid row is available now, the bonus row 3 hours later');
select is(
  (select array[available_cents, pending_cents, spendable_cents]
     from public.wallet_balance('00000000-0000-4000-8000-0000000a5145', '00000000-0000-4000-8000-000000015145', 'mxn', false, now())),
  array[100000, 15000, 100000], 'wallet_balance counts the paid part as spendable at once, the bonus pending');

-- Guest C: a caller that passes only a past paid time still waits for the bonus.
insert into public.wallet_purchases (id, consumer_id, place_id, amount_cents, currency, status, stripe_account_id,
                                     voucher, bonus_cents, application_fee_cents, stripe_checkout_session_id)
values ('00000000-0000-4000-8000-0000001d5145', '00000000-0000-4000-8000-0000000c5145', '00000000-0000-4000-8000-000000015145',
        10000, 'mxn', 'open', 'acct_test_5145', 'voucher_200', 1000, 500, 'cs_test_5145c');
do $$ begin
  perform public.wallet_credit_purchase('00000000-0000-4000-8000-0000001d5145', 'pi_test_5145c', now() - interval '1 day');
end $$;
select ok(
  (select available_at >= now() + interval '3 hours' from public.wallet_entries
    where purchase_id = '00000000-0000-4000-8000-0000001d5145' and kind = 'bonus'),
  'with the bonus time left out, the bonus row is never available before now + 3 hours');
select is(
  (select (q ->> 'credit_cents')::int
     from public.pay_bill_quote('00000000-0000-4000-8000-0000000c5145', '00000000-0000-4000-8000-000000015145', 'mxn', false, 50000, 0) q),
  10000, 'a settled voucher''s paid credit applies to the open bill at once; its bonus (and the cashback, 1 hour after its bill) does not yet');

-- Guest B: an explicit bonus time is kept.
insert into public.wallet_purchases (id, consumer_id, place_id, amount_cents, currency, status, stripe_account_id,
                                     voucher, bonus_cents, application_fee_cents, stripe_checkout_session_id)
values ('00000000-0000-4000-8000-0000000b5146', '00000000-0000-4000-8000-0000000b5145', '00000000-0000-4000-8000-000000015145',
        10000, 'mxn', 'open', 'acct_test_5145', 'voucher_200', 1000, 500, 'cs_test_5145b');
do $$ begin
  perform public.wallet_credit_purchase('00000000-0000-4000-8000-0000000b5146', 'pi_test_5145b', now(), now() + interval '3 hours');
end $$;
select is(
  (select available_at from public.wallet_entries where purchase_id = '00000000-0000-4000-8000-0000000b5146' and kind = 'bonus'),
  now() + interval '3 hours', 'the bonus row takes the time the settle path passed');

-- ━━━ Refunds, split by part ━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━

-- Guest B, inside the 3 hours, nothing spent: a partial refund of MX$40.
select is(
  (select r ->> 'status' || ':' || (r ->> 'paid_reversed_cents') || ':' || (r ->> 'bonus_reversed_cents') || ':' || (r ->> 'uncovered_cents')
     from public.wallet_refund_purchase('00000000-0000-4000-8000-0000000b5146', 4000) r),
  'partly_refunded:4000:400:0', 'a partial refund of X reverses X of paid and X x bonus / price of the bonus');
select is(
  (select string_agg((-amount_cents)::text || '@' || case when available_at = now() then 'now' else 'bonus' end, ',' order by available_at)
     from public.wallet_entries where purchase_id = '00000000-0000-4000-8000-0000000b5146' and kind = 'reversal'),
  '4000@now,400@bonus', 'inside the 3 hours: the paid reversal is available now, the bonus reversal at the bonus row''s time');
select is(
  array[(select available_cents from public.wallet_balance('00000000-0000-4000-8000-0000000b5145', '00000000-0000-4000-8000-000000015145', 'mxn', false, now())),
        (select available_cents from public.wallet_balance('00000000-0000-4000-8000-0000000b5145', '00000000-0000-4000-8000-000000015145', 'mxn', false, now() + interval '3 hours' - interval '1 second')),
        (select available_cents from public.wallet_balance('00000000-0000-4000-8000-0000000b5145', '00000000-0000-4000-8000-000000015145', 'mxn', false, now() + interval '3 hours' + interval '1 second'))],
  array[6000, 6000, 6600], 'Available at now, at bonus time - 1s and + 1s: never negative, the bonus lands net');
select is(
  (select r ->> 'status' || ':' || (r ->> 'reversed_cents') || ':' || (r ->> 'uncovered_cents')
     from public.wallet_refund_purchase('00000000-0000-4000-8000-0000000b5146', 10000) r),
  'refunded:6600:0', 'the full refund inside the 3 hours reverses the rest of the paid row and drops the rest of the bonus');
select is(
  array[(select available_cents from public.wallet_balance('00000000-0000-4000-8000-0000000b5145', '00000000-0000-4000-8000-000000015145', 'mxn', false, now())),
        (select available_cents + pending_cents from public.wallet_balance('00000000-0000-4000-8000-0000000b5145', '00000000-0000-4000-8000-000000015145', 'mxn', false, now() + interval '4 hours'))],
  array[0, 0], 'nothing of it is left, now or after the bonus time');

-- Guest A pays a MX$900 bill with the voucher's paid part, then the voucher
-- is refunded in full.
insert into public.wallet_payments (id, consumer_id, place_id, amount_cents, credit_cents, card_cents, currency, status, paid_at)
values ('00000000-0000-4000-8000-0000000c5146', '00000000-0000-4000-8000-0000000a5145', '00000000-0000-4000-8000-000000015145',
        90000, 90000, 0, 'mxn', 'paid', now());
insert into public.wallet_entries (consumer_id, place_id, kind, amount_cents, currency, payment_id, livemode)
values ('00000000-0000-4000-8000-0000000a5145', '00000000-0000-4000-8000-000000015145', 'spend', -90000, 'mxn',
        '00000000-0000-4000-8000-0000000c5146', false);
select is(
  (select r ->> 'status' || ':' || (r ->> 'bonus_reversed_cents') || ':' || (r ->> 'paid_reversed_cents') || ':' || (r ->> 'uncovered_cents')
     from public.wallet_refund_purchase('00000000-0000-4000-8000-0000000d5145', 100000) r),
  'needs_review:15000:10000:90000',
  'after the paid part paid a bill: the bonus reverses (its own cap), the paid part is capped by what is available, the spent part is uncovered');
select is(
  (select array[refunded_cents, uncovered_cents] from public.wallet_purchases where id = '00000000-0000-4000-8000-0000000d5145'),
  array[100000, 90000], 'the purchase records the uncovered part for the operator (needs_review)');
select is(
  array[(select available_cents from public.wallet_balance('00000000-0000-4000-8000-0000000a5145', '00000000-0000-4000-8000-000000015145', 'mxn', false, now())),
        (select available_cents from public.wallet_balance('00000000-0000-4000-8000-0000000a5145', '00000000-0000-4000-8000-000000015145', 'mxn', false, now() + interval '3 hours' - interval '1 second')),
        (select available_cents from public.wallet_balance('00000000-0000-4000-8000-0000000a5145', '00000000-0000-4000-8000-000000015145', 'mxn', false, now() + interval '3 hours' + interval '1 second'))],
  array[0, 0, 0], 'Available is never negative at now, at bonus time - 1s or + 1s');
select is(
  (select coalesce(sum(amount_cents), 0)::int from public.wallet_entries where payment_id = '00000000-0000-4000-8000-0000000c5146'),
  -90000, 'what the guest spent on the bill is never clawed back');

-- ━━━ Where the purchase started ━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━

select is((select origin from public.wallet_purchases where id = '00000000-0000-4000-8000-0000000d5145'), 'pay_bill',
  'a Pay Bill offer purchase carries origin pay_bill');
select throws_ok(
  $$insert into public.wallet_purchases (consumer_id, place_id, amount_cents, currency, status, stripe_account_id, voucher, bonus_cents, origin)
    values ('00000000-0000-4000-8000-0000000a5145', '00000000-0000-4000-8000-000000015145', 10000, 'mxn', 'open', 'acct_test_5145', 'voucher_200', 1000, 'elsewhere')$$,
  '23514', null, 'origin is pay_bill or nothing');
-- Its own statement: a query cannot see rows a function it calls inserts
-- (one snapshot per statement).
-- MESITA-5409: the buy reads its limit from the place's credit lines.
insert into public.place_credit_lines (place_id, livemode, request_id, currency, fx_source, local_cents,
                                       fee_min_bps, fee_max_bps, fee_bps, terms_version, text_sha256, status, decided_at)
values ('00000000-0000-4000-8000-000000015145', false, gen_random_uuid(), 'MXN', 'manual', 100000000, 500, 500, 500,
        'legacy-2026-12', (select sha256 from public.credit_terms where version = 'legacy-2026-12'), 'approved', now());
create temp table open_5145 as
  select (public.wallet_open_purchase(
      jsonb_build_object('consumer_id', '00000000-0000-4000-8000-0000000b5145', 'place_id', '00000000-0000-4000-8000-000000015145',
        'amount_cents', 100000, 'currency', 'mxn', 'livemode', false, 'stripe_account_id', 'acct_test_5145',
        'voucher', 'voucher_1000', 'bonus_cents', 15000, 'application_fee_cents', 5000,
        'request_id', '00000000-0000-4000-8000-0000000e5146', 'pay_source', 'card', 'origin', 'pay_bill'),
      '[]'::jsonb, 100000000) ->> 'purchase_id')::uuid as id;
select is(
  (select origin from public.wallet_purchases where id = (select id from open_5145)),
  'pay_bill', 'wallet_open_purchase stores the lead''s origin');
select * from finish();
rollback;
