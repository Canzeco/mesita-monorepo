-- MESITA-6603 (money) — the closure cancel and a refund read the wallet at
-- the clock under wallet_lock. A gift sent at the same moment can win the
-- lock and commit its gift_out first, with available_at = now() of its own,
-- later, transaction. Read at the call's start that debit is pending, so
-- Available still shows the gifted credit and a reversal capped by it would
-- take the guest's ledger below zero.
--
-- In one test transaction now() never moves, so the race is staged: each
-- gift_out is written with available_at = clock_timestamp(), later than the
-- call's now(), as the winning send's row would be.
begin;
create extension if not exists pgtap with schema public;
select plan(8);

create function pg_temp.guest(p_n integer) returns uuid language sql as $$
  select ('00000000-0000-4000-8000-0000000' || p_n || '6603')::uuid $$;
create function pg_temp.place() returns uuid language sql as $$ select '00000000-0000-4000-8000-00000a016603'::uuid $$;
create function pg_temp.pid(p_n integer) returns uuid language sql as $$
  select ('00000000-0000-4000-8000-00000b0' || p_n || '6603')::uuid $$;
create function pg_temp.ledger(p_n integer) returns integer language sql as $$
  select coalesce(sum(amount_cents), 0)::integer from public.wallet_entries
   where consumer_id = pg_temp.guest(p_n) and place_id = pg_temp.place() $$;

insert into auth.users (id) values (pg_temp.guest(1)), (pg_temp.guest(2));
insert into public.consumers (id, first_name) values (pg_temp.guest(1), 'Guest'), (pg_temp.guest(2), 'Guest');
insert into public.places (id, slug, status, content_status, currency, name) values
  (pg_temp.place(), 'mesita-6603-a', 'active', 'generating', 'MXN', 'Clock Place');
update public.place_google set google_name = 'Clock Place' where place_id = pg_temp.place();

-- Each guest: one paid MX$200 voucher (+ MX$20 bonus), all landed a minute ago.
insert into public.wallet_purchases (id, consumer_id, place_id, amount_cents, currency, status, stripe_account_id,
                                     voucher, bonus_cents, application_fee_cents, stripe_checkout_session_id)
values (pg_temp.pid(1), pg_temp.guest(1), pg_temp.place(), 20000, 'mxn', 'open', 'acct_test_6603',
        'voucher_200', 2000, 0, 'cs_test_6603_1'),
       (pg_temp.pid(2), pg_temp.guest(2), pg_temp.place(), 20000, 'mxn', 'open', 'acct_test_6603',
        'voucher_200', 2000, 0, 'cs_test_6603_2');
select public.wallet_credit_purchase(pg_temp.pid(1), 'pi_test_6603_1', now() - interval '1 minute', now() - interval '1 minute');
select public.wallet_credit_purchase(pg_temp.pid(2), 'pi_test_6603_2', now() - interval '1 minute', now() - interval '1 minute');

update public.places set closed_at = now(), closed_by = pg_temp.guest(1), closed_note = 'probe' where id = pg_temp.place();

-- The gifts that won the lock: each guest's whole MX$220 out, at a later clock.
insert into public.wallet_gifts (id, sender_id, place_id, amount_cents, currency, livemode, token_hash, request_id)
values ('00000000-0000-4000-8000-00000c016603', pg_temp.guest(1), pg_temp.place(), 22000, 'mxn', false,
        repeat('e', 64), '00000000-0000-4000-8000-00000d016603'),
       ('00000000-0000-4000-8000-00000c026603', pg_temp.guest(2), pg_temp.place(), 22000, 'mxn', false,
        repeat('f', 64), '00000000-0000-4000-8000-00000d026603');
select pg_sleep(0.01);
insert into public.wallet_entries (consumer_id, place_id, kind, amount_cents, currency, gift_id, livemode, available_at)
values (pg_temp.guest(1), pg_temp.place(), 'gift_out', -22000, 'mxn', '00000000-0000-4000-8000-00000c016603', false, clock_timestamp()),
       (pg_temp.guest(2), pg_temp.place(), 'gift_out', -22000, 'mxn', '00000000-0000-4000-8000-00000c026603', false, clock_timestamp());

select is((select available_cents from public.wallet_balance(pg_temp.guest(1), pg_temp.place(), 'mxn', false, now())), 22000,
  'read at the transaction''s start, the gift_out is pending and Available still reads MX$220 (the hazard)');

-- The closure cancel: the MX$20 bonus is gone with the gift, nothing to take.
select is((public.wallet_closure_cancel(pg_temp.pid(1), 2000) ->> 'cancelled_cents')::integer, 0,
  'the closure cancel reads at the clock: the gift_out is subtracted and nothing is cancelled');
select is((select count(*)::integer from public.wallet_entries where purchase_id = pg_temp.pid(1) and reason = 'closure'), 0,
  'no closure reversal is written');
select is(pg_temp.ledger(1), 0, 'the guest''s ledger stays at zero, never below');

-- A full card refund: the credit is gone with the gift, so it is all uncovered.
select is((public.wallet_refund_purchase(pg_temp.pid(2), 20000) ->> 'reversed_cents')::integer, 0,
  'the refund reads at the clock: nothing is reversed out of the gifted credit');
select is((select status || ':' || uncovered_cents from public.wallet_purchases where id = pg_temp.pid(2)), 'needs_review:22000',
  'the whole MX$220 is booked uncovered and the purchase goes to needs_review');
select is(pg_temp.ledger(2), 0, 'the refunded guest''s ledger stays at zero, never below');

select ok(
  has_function_privilege('service_role', 'public.wallet_closure_cancel(uuid, integer)', 'execute')
    and not has_function_privilege('authenticated', 'public.wallet_closure_cancel(uuid, integer)', 'execute')
    and has_function_privilege('service_role', 'public.wallet_refund_purchase(uuid, integer, text)', 'execute')
    and not has_function_privilege('authenticated', 'public.wallet_refund_purchase(uuid, integer, text)', 'execute'),
  'both stay service role only');

select * from finish();
rollback;
