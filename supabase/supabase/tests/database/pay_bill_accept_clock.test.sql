-- MESITA-6600 (money) — Pay reads the wallet at the clock under the locks.
-- A gift sent at the same moment can win wallet_lock and commit its gift_out
-- first, with available_at = now() of its own, later, transaction. The
-- accept must see that debit: it re-prices (quote_changed) and never holds
-- the same credit for the bill.
--
-- In one test transaction now() never moves, so the race is staged: the
-- gift_out is written with available_at = clock_timestamp(), later than the
-- accept's default p_now (now()), as the winning send's row would be.
begin;
create extension if not exists pgtap with schema public;
select plan(7);

insert into auth.users (id) values ('00000000-0000-4000-8000-000000016600');
insert into public.consumers (id, first_name) values ('00000000-0000-4000-8000-000000016600', 'Guest');
insert into public.places (id, slug, status, content_status, currency, name) values
  ('00000000-0000-4000-8000-00000a016600', 'mesita-6600-a', 'active', 'generating', 'MXN', 'Clock Place');
update public.place_google set google_name = 'Clock Place' where place_id = '00000000-0000-4000-8000-00000a016600';
insert into public.place_payment_accounts (place_id, stripe_account_id, livemode, charges_enabled)
values ('00000000-0000-4000-8000-00000a016600', 'acct_test_6600', false, true);

-- One paid MX$200 voucher (+ MX$20 bonus), available a minute ago.
insert into public.wallet_purchases (id, consumer_id, place_id, amount_cents, currency, status, stripe_account_id,
                                     voucher, bonus_cents, application_fee_cents, stripe_checkout_session_id)
values ('00000000-0000-4000-8000-00000b016600', '00000000-0000-4000-8000-000000016600',
        '00000000-0000-4000-8000-00000a016600', 20000, 'mxn', 'open', 'acct_test_6600', 'voucher_200', 2000, 0,
        'cs_test_6600');
select public.wallet_credit_purchase('00000000-0000-4000-8000-00000b016600', 'pi_test_6600',
  now() - interval '1 minute', now() - interval '1 minute');

create function pg_temp.bill() returns public.pay_bills language sql as $$
  select * from public.pay_bills where consumer_id = '00000000-0000-4000-8000-000000016600'; $$;

select public.pay_code_set('00000000-0000-4000-8000-000000016600', repeat(md5('qr6600'), 2));
select public.pay_bill_send(
  (public.pay_bill_open(repeat(md5('qr6600'), 2), null, '00000000-0000-4000-8000-00000a016600', 'mxn', false, repeat('d', 64))->>'bill_id')::uuid,
  '00000000-0000-4000-8000-00000a016600', 0, 50000, 5000, repeat('d', 64), 15, now());

-- The gift that won the lock: all MX$220 out, written at its own later clock.
insert into public.wallet_gifts (id, sender_id, place_id, amount_cents, currency, livemode, token_hash, request_id)
values ('00000000-0000-4000-8000-00000c016600', '00000000-0000-4000-8000-000000016600',
        '00000000-0000-4000-8000-00000a016600', 22000, 'mxn', false, repeat('f', 64),
        '00000000-0000-4000-8000-00000d016600');
select pg_sleep(0.01);
insert into public.wallet_entries (consumer_id, place_id, kind, amount_cents, currency, gift_id, livemode, available_at)
values ('00000000-0000-4000-8000-000000016600', '00000000-0000-4000-8000-00000a016600', 'gift_out', -22000, 'mxn',
        '00000000-0000-4000-8000-00000c016600', false, clock_timestamp());

select is(((pg_temp.bill()).quote->>'credit_cents')::integer, 22000, 'the sent bill used the MX$220 the guest held');
select is((select spendable_cents from public.wallet_balance('00000000-0000-4000-8000-000000016600',
             '00000000-0000-4000-8000-00000a016600', 'mxn', false, now())), 22000,
  'read at the transaction''s start, the gift_out is pending and spendable still reads MX$220 (the hazard)');
select is(public.pay_bill_accept((pg_temp.bill()).id, '00000000-0000-4000-8000-000000016600', 1, repeat('a', 64))->>'code',
  'quote_changed', 'Pay reads at the clock under the locks: the gift_out is subtracted and the bill re-prices');
select is((pg_temp.bill()).version || ':' || ((pg_temp.bill()).quote->>'credit_cents'), '2:0',
  'the new quote holds no credit');
select is((select count(*)::integer from public.wallet_payments
            where bill_id = (pg_temp.bill()).id and status in ('opening', 'open') and credit_cents > 0), 0,
  'no credit is held for the bill: the gifted MX$220 is not spent twice');
select is(public.pay_bill_accept((pg_temp.bill()).id, '00000000-0000-4000-8000-000000016600', 2, repeat('a', 64))->>'outcome',
  'accepted', 'Pay at the new version goes through');
select is((pg_temp.bill()).credit_cents, 0, 'with no credit: the guest pays the whole bill outside');

select * from finish();
rollback;
