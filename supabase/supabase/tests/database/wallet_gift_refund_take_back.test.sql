-- MESITA-6775 — a refund or a lost dispute that finds the credit in an open
-- gift link cannot be beaten by taking the link back.
--
-- The sequence: buy credit, wait out the gift dispute window, send it to a
-- link you keep, have the card refunded (or lose the dispute), take the link
-- back. The refund finds nothing Available and books it uncovered; the
-- take-back then reverses out of the returning credit what is uncovered, so
-- the guest never holds both the money and the credit. Run against the real
-- functions: wallet_credit_purchase, wallet_send_credit,
-- wallet_refund_purchase, wallet_take_back_gift.

begin;

create extension if not exists pgtap with schema public;

select plan(17);

insert into auth.users (id) values
  ('00000000-0000-4000-8000-0000000a6775'),
  ('00000000-0000-4000-8000-0000000b6775');
insert into public.consumers (id) values
  ('00000000-0000-4000-8000-0000000a6775'),
  ('00000000-0000-4000-8000-0000000b6775');
insert into public.places (id, slug, status, content_status, currency, name) values
  ('00000000-0000-4000-8000-000000016775', 'mesita-6775-gift-refund-probe', 'active', 'generating', 'MXN', 'Gift Refund Probe');
update public.place_google set google_name = 'Gift Refund Probe' where place_id = '00000000-0000-4000-8000-000000016775';

-- Guests A and B each buy a MX$200 voucher with a MX$20 bonus: MX$220
-- Available. Bought 200 days ago, out of the gift dispute window, so all of
-- it can be gifted.
insert into public.wallet_purchases (id, consumer_id, place_id, amount_cents, currency, status, stripe_account_id,
                                     voucher, bonus_cents, application_fee_cents, stripe_checkout_session_id)
values ('00000000-0000-4000-8000-0000000c6775', '00000000-0000-4000-8000-0000000a6775',
        '00000000-0000-4000-8000-000000016775', 20000, 'mxn', 'open', 'acct_test_6775', 'voucher_200', 2000, 1000, 'cs_test_6775_a'),
       ('00000000-0000-4000-8000-0000000d6775', '00000000-0000-4000-8000-0000000b6775',
        '00000000-0000-4000-8000-000000016775', 20000, 'mxn', 'open', 'acct_test_6775', 'voucher_200', 2000, 1000, 'cs_test_6775_b');
do $$ begin
  perform wallet_credit_purchase('00000000-0000-4000-8000-0000000c6775', 'pi_test_6775_a', now() - interval '1 minute', now() - interval '1 minute');
  perform wallet_credit_purchase('00000000-0000-4000-8000-0000000d6775', 'pi_test_6775_b', now() - interval '1 minute', now() - interval '1 minute');
end $$;
update public.wallet_purchases set paid_at = now() - interval '200 days'
 where id in ('00000000-0000-4000-8000-0000000c6775', '00000000-0000-4000-8000-0000000d6775');

create function pg_temp.avail(p uuid) returns integer language sql as $$
  select available_cents from public.wallet_balance(p, '00000000-0000-4000-8000-000000016775', 'mxn', false)
$$;

-- ━━━ A: everything in one link, a full refund, the link taken back ━━━━━━━━━━

create temp table a_link as
  select wallet_send_credit('00000000-0000-4000-8000-0000000a6775', '00000000-0000-4000-8000-000000016775', 22000, 'MXN', false,
                            '00000000-0000-4000-8000-00000000a675', repeat('6', 64)) as r;

select is((select r ->> 'outcome' from a_link), 'sent', 'A sends all MX$220 to a link they keep');

create temp table a_refund as
  select wallet_refund_purchase('00000000-0000-4000-8000-0000000c6775', 20000, 'refund') as r;

select is(
  (select (r ->> 'reversed_cents') || ':' || (r ->> 'uncovered_cents') || ':' || (r ->> 'status') from a_refund),
  '0:22000:needs_review',
  'the refund finds nothing Available: all MX$220 booked uncovered'
);

create temp table a_back as
  select wallet_take_back_gift((select (r ->> 'gift_id')::uuid from a_link), '00000000-0000-4000-8000-0000000a6775') as r;

select is(
  (select (r ->> 'outcome') || ':' || (r ->> 'recovered_cents') from a_back),
  'taken_back:22000',
  'taking the link back reverses the uncovered MX$220 out of it'
);

select is(pg_temp.avail('00000000-0000-4000-8000-0000000a6775'), 0,
  'A holds no credit: the refunded money is not held twice');

select is(
  (select uncovered_cents || ':' || status from public.wallet_purchases where id = '00000000-0000-4000-8000-0000000c6775'),
  '0:refunded',
  'nothing is left uncovered and the purchase leaves needs_review for refunded'
);

select is(
  (select count(*)::integer from public.wallet_entries
    where purchase_id = '00000000-0000-4000-8000-0000000c6775' and kind = 'reversal' and reason = 'gift_back' and amount_cents = -22000),
  1,
  'one reversal, on the purchase, reason gift_back'
);

select is(
  wallet_take_back_gift((select (r ->> 'gift_id')::uuid from a_link), '00000000-0000-4000-8000-0000000a6775') ->> 'outcome',
  'already_taken_back',
  'a second take-back answers already_taken_back'
);

select is(pg_temp.avail('00000000-0000-4000-8000-0000000a6775'), 0, 'and gives nothing more');

select is(
  wallet_refund_purchase('00000000-0000-4000-8000-0000000c6775', 20000, 'refund') ->> 'outcome',
  'already_applied',
  'the refund replayed takes nothing more'
);

-- ━━━ B: two links, a lost dispute in two parts ━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━

create temp table b_links (k text, r jsonb);
insert into b_links select 'one', wallet_send_credit('00000000-0000-4000-8000-0000000b6775', '00000000-0000-4000-8000-000000016775', 12000, 'MXN', false,
                                                     '00000000-0000-4000-8000-00000000b675', repeat('7', 64));
insert into b_links select 'two', wallet_send_credit('00000000-0000-4000-8000-0000000b6775', '00000000-0000-4000-8000-000000016775', 10000, 'MXN', false,
                                                     '00000000-0000-4000-8000-00000000b676', repeat('8', 64));

select is(pg_temp.avail('00000000-0000-4000-8000-0000000b6775'), 0, 'B sends MX$120 and MX$100 to two links');

select is(
  wallet_refund_purchase('00000000-0000-4000-8000-0000000d6775', 10000, 'dispute_lost') ->> 'uncovered_cents',
  '11000',
  'a lost dispute for MX$100 finds nothing Available: MX$110 (with its bonus share) uncovered'
);

select is(
  wallet_take_back_gift((select (r ->> 'gift_id')::uuid from b_links where k = 'one'), '00000000-0000-4000-8000-0000000b6775') ->> 'recovered_cents',
  '11000',
  'taking back the MX$120 link reverses the MX$110 uncovered, no more'
);

select is(pg_temp.avail('00000000-0000-4000-8000-0000000b6775'), 1000, 'B keeps the MX$10 the dispute did not take');

select is(
  (select uncovered_cents || ':' || status from public.wallet_purchases where id = '00000000-0000-4000-8000-0000000d6775'),
  '0:partly_refunded',
  'nothing uncovered: the purchase reads partly_refunded'
);

select is(
  wallet_take_back_gift((select (r ->> 'gift_id')::uuid from b_links where k = 'two'), '00000000-0000-4000-8000-0000000b6775') ->> 'recovered_cents',
  '0',
  'the second link comes back whole: nothing left uncovered'
);

select is(
  wallet_refund_purchase('00000000-0000-4000-8000-0000000d6775', 20000, 'dispute_lost') ->> 'reversed_cents',
  '11000',
  'the rest of the dispute now finds the credit Available and reverses it'
);

select is(
  pg_temp.avail('00000000-0000-4000-8000-0000000b6775') || ':' ||
  (select uncovered_cents || ':' || status from public.wallet_purchases where id = '00000000-0000-4000-8000-0000000d6775'),
  '0:0:refunded',
  'B ends with no credit, nothing uncovered, the purchase refunded'
);

select * from finish();

rollback;
