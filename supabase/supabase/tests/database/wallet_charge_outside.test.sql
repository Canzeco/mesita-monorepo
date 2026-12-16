-- MESITA-3545 — Payments Flow v2, step A: the waiter's charge takes a tip;
-- the outside start is capped under the pair lock (credit first, credit
-- covering the bill answers credit_covers, two outside bills a guest a day
-- at a place); a replay never reopens an expired bill.

begin;

create extension if not exists pgtap with schema public;

select plan(11);

insert into auth.users (id) values ('00000000-0000-4000-8000-0000000a3545'), ('00000000-0000-4000-8000-0000000b3545');
insert into public.consumers (id) values ('00000000-0000-4000-8000-0000000a3545'), ('00000000-0000-4000-8000-0000000b3545');
insert into public.places (id, slug, status, content_status, currency, name) values
  ('00000000-0000-4000-8000-000000013545', 'mesita-3545-probe', 'active', 'generating', 'MXN', 'Charge Outside Probe');
update public.place_google set google_name = 'Charge Outside Probe' where place_id = '00000000-0000-4000-8000-000000013545';

-- Guest A holds $220MX Available at the place (a $200MX voucher and its bonus).
insert into public.wallet_purchases (id, consumer_id, place_id, amount_cents, currency, status, stripe_account_id,
                                     voucher, bonus_cents, application_fee_cents, stripe_checkout_session_id)
values ('00000000-0000-4000-8000-0000000d3545', '00000000-0000-4000-8000-0000000a3545',
        '00000000-0000-4000-8000-000000013545', 20000, 'mxn', 'open', 'acct_test_3545',
        'voucher_200', 2000, 1000, 'cs_test_3545');
do $$ begin
  perform wallet_credit_purchase('00000000-0000-4000-8000-0000000d3545', 'pi_test_3545', now() - interval '1 minute', now() - interval '1 minute');
end $$;

-- ━━━ Shape and access ━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━

select has_column('public', 'wallet_payments', 'charge_amount_cents', 'a payment keeps the waiter''s bill');

select ok(
  not has_function_privilege('authenticated', 'public.wallet_open_outside_capped(uuid, uuid, integer, integer, text, boolean, uuid, text, text, timestamptz, integer)', 'EXECUTE')
    and not has_function_privilege('anon', 'public.wallet_open_outside_capped(uuid, uuid, integer, integer, text, boolean, uuid, text, text, timestamptz, integer)', 'EXECUTE'),
  'client roles cannot open a capped outside bill');

-- ━━━ The capped start ━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━

select is(
  wallet_open_outside_capped('00000000-0000-4000-8000-0000000a3545', '00000000-0000-4000-8000-000000013545', 20000, 0,
    'mxn', false, '00000000-0000-4000-8000-0000000e3545', null, null, now() + interval '30 minutes', 2)->>'code',
  'credit_covers', 'credit covering the bill leaves nothing to pay outside');

create temp table first on commit drop as
select wallet_open_outside_capped('00000000-0000-4000-8000-0000000a3545', '00000000-0000-4000-8000-000000013545', 45000, 4500,
  'mxn', false, '00000000-0000-4000-8000-0000000f3545', null, 'T1', now() + interval '30 minutes', 2) as r;

select is((select r->>'outcome' from first), 'opened', 'a bill larger than the credit opens');
select is((select (r->>'credit_cents')::int from first), 22000, 'credit first: all of the guest''s $220MX');
select is((select (r->>'outside_cents')::int from first), 23000, 'the rest is paid outside');
select is(
  wallet_open_outside_capped('00000000-0000-4000-8000-0000000a3545', '00000000-0000-4000-8000-000000013545', 45000, 4500,
    'mxn', false, '00000000-0000-4000-8000-0000000f3545', null, 'T1', now() + interval '30 minutes', 2)->>'outcome',
  'in_progress', 'the same request replays to the open bill');

-- A second bill today (no credit left: all outside), then the limit.
select is(
  wallet_open_outside_capped('00000000-0000-4000-8000-0000000a3545', '00000000-0000-4000-8000-000000013545', 10000, 0,
    'mxn', false, '00000000-0000-4000-8000-000000103545', null, null, now() + interval '30 minutes', 2)->>'outcome',
  'opened', 'a second outside bill the same day opens');
select is(
  wallet_open_outside_capped('00000000-0000-4000-8000-0000000a3545', '00000000-0000-4000-8000-000000013545', 10000, 0,
    'mxn', false, '00000000-0000-4000-8000-000000113545', null, null, now() + interval '30 minutes', 2)->>'code',
  'outside_limit', 'a third one the same day answers outside_limit');

-- ━━━ A replay never reopens an expired bill ━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━

update public.wallet_payments set status = 'expired', stripe_error = 'cancelled'
 where request_id = '00000000-0000-4000-8000-000000103545';
select is(
  wallet_open_outside('00000000-0000-4000-8000-0000000a3545', '00000000-0000-4000-8000-000000013545', 0, 10000, 0,
    'mxn', false, '00000000-0000-4000-8000-000000103545', null, null, now() + interval '30 minutes')->>'code',
  'closed', 'a replay of a cancelled bill answers closed');
select is((select status from public.wallet_payments where request_id = '00000000-0000-4000-8000-000000103545'),
  'expired', 'and it stays closed');

select * from finish();

rollback;
