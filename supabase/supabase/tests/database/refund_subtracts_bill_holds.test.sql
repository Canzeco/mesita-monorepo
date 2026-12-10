-- MESITA-6602 (money): a refund or a lost dispute never hands back credit an
-- accepted bill holds. wallet_refund_purchase reverses landed credit only out
-- of what open or opening payments leave and books the rest uncovered
-- (needs_review); wallet_refund_begin's spent-credit test counts the hold as
-- spent. The open bill itself is left alone.

begin;

create extension if not exists pgtap with schema public;

select plan(10);

create function pg_temp.guest(p_n integer) returns uuid language sql as $$
  select ('00000000-0000-4000-8000-0000000a' || p_n::text || '602')::uuid $$;
create function pg_temp.place() returns uuid language sql as $$ select '00000000-0000-4000-8000-000000006602'::uuid $$;
create function pg_temp.pid(p_n integer) returns uuid language sql as $$
  select ('00000000-0000-4000-8000-000000' || lpad(p_n::text, 2, '0') || '6602')::uuid $$;
create function pg_temp.pay(p_n integer) returns uuid language sql as $$
  select ('00000000-0000-4000-8000-0000000b' || p_n::text || '602')::uuid $$;

insert into auth.users (id) select pg_temp.guest(n) from generate_series(1, 2) n;
insert into public.consumers (id) select pg_temp.guest(n) from generate_series(1, 2) n;
insert into public.places (id, slug, status, content_status, currency, name) values
  (pg_temp.place(), 'mesita-6602-probe', 'active', 'generating', 'MXN', 'Bill Hold Probe');
update public.place_google set google_name = 'Bill Hold Probe' where place_id = pg_temp.place();

-- Each guest: one purchase, MX$1,000 + MX$150 bonus, landed (spendable now).
insert into public.wallet_purchases (id, consumer_id, place_id, amount_cents, currency, status, stripe_account_id,
                                     voucher, bonus_cents, application_fee_cents, stripe_checkout_session_id)
select pg_temp.pid(n), pg_temp.guest(n), pg_temp.place(), 100000, 'mxn', 'open', 'acct_test_6602',
       'voucher_1000', 15000, 5000, 'cs_test_6602_' || n
  from generate_series(1, 2) n;
select public.wallet_credit_purchase(pg_temp.pid(n), 'pi_test_6602_' || n, now() - interval '1 minute', now() - interval '1 minute')
  from generate_series(1, 2) n;

-- Each guest accepted a bill: MX$1,000 of credit held by an open payment.
insert into public.wallet_payments (id, consumer_id, place_id, amount_cents, credit_cents, card_cents, currency, status, stripe_account_id)
select pg_temp.pay(n), pg_temp.guest(n), pg_temp.place(), 100000, 100000, 0, 'mxn', 'open', 'acct_test_6602'
  from generate_series(1, 2) n;

-- ━━━ The reversal: a full refund with an open credit bill ━━━━━━━━━━━━━━━━━━━

create temp table r1 as select public.wallet_refund_purchase(pg_temp.pid(1), 100000, 'dispute_lost') as j;

select is((select (j ->> 'reversed_cents')::integer from r1), 15000,
  'the refund reverses only the credit the open bill does not hold');
select is((select (j ->> 'uncovered_cents')::integer from r1), 100000,
  'the held MX$1,000 is booked uncovered');
select is((select status || '|' || uncovered_cents from public.wallet_purchases where id = pg_temp.pid(1)),
  'needs_review|100000', 'and the purchase goes to needs_review');
select is((select sum(amount_cents)::integer from public.wallet_entries where consumer_id = pg_temp.guest(1)), 100000,
  'the ledger still covers the held bill: it cannot go below zero when the waiter closes it');
select is((select status from public.wallet_payments where id = pg_temp.pay(1)), 'open',
  'the guest''s open bill is left alone');

-- ━━━ The refund claim: p_check_spent with an open credit bill ━━━━━━━━━━━━━━━

create temp table b1 as select public.wallet_refund_begin(pg_temp.pid(2), null, 100000, 100000, null, true) as j;

select is((select j ->> 'code' from b1), 'credit_spent',
  'an admin refund of credit an open bill holds is refused credit_spent');
select is((select (j ->> 'spent_cents')::integer from b1), 100000,
  'with the held amount as spent');
select is((select count(*)::integer from public.wallet_refund_attempts where purchase_id = pg_temp.pid(2)), 0,
  'and no refund attempt is claimed');

-- The bill ends: the credit is the guest's again and the refund may go.
update public.wallet_payments set status = 'expired' where id = pg_temp.pay(2);

select is((select (public.wallet_refund_begin(pg_temp.pid(2), null, 100000, 100000, null, true) ->> 'ok')::boolean), true,
  'with the hold gone the same refund is claimed');
select is((select (public.wallet_refund_purchase(pg_temp.pid(2), 100000) ->> 'reversed_cents')::integer), 115000,
  'and it reverses the whole credit');

select * from finish();
rollback;
