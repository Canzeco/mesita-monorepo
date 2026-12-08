-- MESITA-6355 (money): wallet_closure_cancel, the closure refund's last step.
-- Only at a closed place; it cancels what is left of a purchase's credit
-- (the bonus left after the card refund), a pending part dated when it
-- lands, never more than the purchase's own credit, and a second call takes
-- nothing.

begin;

create extension if not exists pgtap with schema public;

select plan(10);

create function pg_temp.guest() returns uuid language sql as $$ select '00000000-0000-4000-8000-0000000a6355'::uuid $$;
create function pg_temp.place() returns uuid language sql as $$ select '00000000-0000-4000-8000-000000006355'::uuid $$;
create function pg_temp.pid(p_n integer) returns uuid language sql as $$
  select ('00000000-0000-4000-8000-000000' || lpad(p_n::text, 2, '0') || '6355')::uuid $$;
create function pg_temp.ledger() returns integer language sql as $$
  select coalesce(sum(amount_cents), 0)::integer from public.wallet_entries
   where consumer_id = pg_temp.guest() and place_id = pg_temp.place() $$;

insert into auth.users (id) values (pg_temp.guest());
insert into public.consumers (id) values (pg_temp.guest());
insert into public.places (id, slug, status, content_status, currency, name) values
  (pg_temp.place(), 'mesita-6355-probe', 'active', 'generating', 'MXN', 'Closure Probe');

-- 1: MX$1,000 + MX$150, bonus landed. 2: MX$100 + MX$10, bonus still pending.
insert into public.wallet_purchases (id, consumer_id, place_id, amount_cents, currency, status, stripe_account_id,
                                     voucher, bonus_cents, application_fee_cents, stripe_checkout_session_id)
values (pg_temp.pid(1), pg_temp.guest(), pg_temp.place(), 100000, 'mxn', 'open', 'acct_test_6355',
        'voucher_1000', 15000, 0, 'cs_test_6355_1'),
       (pg_temp.pid(2), pg_temp.guest(), pg_temp.place(), 10000, 'mxn', 'open', 'acct_test_6355',
        'voucher_200', 1000, 0, 'cs_test_6355_2');
select public.wallet_credit_purchase(pg_temp.pid(1), 'pi_test_6355_1', now() - interval '1 hour', now() - interval '1 hour');
select public.wallet_credit_purchase(pg_temp.pid(2), 'pi_test_6355_2', now() - interval '1 minute', now() + interval '3 hours');

select is(
  (select public.wallet_closure_cancel(pg_temp.pid(1), 15000) ->> 'code'), 'place_open',
  'an open place cancels nothing');

update public.places set closed_at = now(), closed_by = pg_temp.guest(), closed_note = 'probe' where id = pg_temp.place();

-- The card refund of MX$1,000 on purchase 1 reverses MX$1,000 + MX$150 share.
select is((select public.wallet_refund_purchase(pg_temp.pid(1), 50000) ->> 'reversed_cents')::integer, 57500,
  'a half refund reverses half the price and half the bonus');
select is((select public.wallet_closure_cancel(pg_temp.pid(1), 7500) ->> 'cancelled_cents')::integer, 7500,
  'the bonus left is cancelled');
select is(
  (select count(*)::integer from public.wallet_entries where purchase_id = pg_temp.pid(1) and reason = 'closure'), 1,
  'as one reversal with reason closure');
select is((select public.wallet_closure_cancel(pg_temp.pid(1), 999999) ->> 'cancelled_cents')::integer, 50000,
  'never more than the purchase''s own credit still standing');
select is((select public.wallet_closure_cancel(pg_temp.pid(1), 999999) ->> 'cancelled_cents')::integer, 0,
  'a second call finds nothing left');

-- Purchase 2: the pending bonus is cancelled with it, when it lands.
select is((select public.wallet_closure_cancel(pg_temp.pid(2), 1000) ->> 'cancelled_cents')::integer, 1000,
  'a pending bonus is cancelled');
select ok(
  (select bool_and(available_at > now()) from public.wallet_entries
    where purchase_id = pg_temp.pid(2) and reason = 'closure'),
  'dated when it lands, so Available never dips below zero');
select is((select available_cents from public.wallet_balance(pg_temp.guest(), pg_temp.place(), 'mxn', false)), 10000,
  'the paid MX$100 is still Available, untouched');

select ok(
  has_function_privilege('service_role', 'public.wallet_closure_cancel(uuid, integer)', 'execute')
    and not has_function_privilege('anon', 'public.wallet_closure_cancel(uuid, integer)', 'execute')
    and not has_function_privilege('authenticated', 'public.wallet_closure_cancel(uuid, integer)', 'execute'),
  'service role only');

select * from finish();
rollback;
