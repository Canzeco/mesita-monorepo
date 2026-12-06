-- MESITA-6199 — wallet_refund_begin claims one Stripe refund per (row, target):
-- the first claim answers an attempt id, a second claim at the same target
-- (a double tap, a retry) answers refund_in_progress and writes nothing, a
-- failed attempt frees its target and the retry counts it as a try, another
-- target is its own claim, a purchase whose credit is all still held passes
-- the spent-credit check, and no client role runs it.

begin;

create extension if not exists pgtap with schema public;

select plan(9);

insert into auth.users (id, email) values ('00000000-0000-4000-8000-0000000a6199', 'guest.6199@example.com');
insert into public.consumers (id, full_name) values ('00000000-0000-4000-8000-0000000a6199', null);
insert into public.places (id, slug, status, content_status, currency, name) values
  ('00000000-0000-4000-8000-000000016199', 'mesita-6199-probe', 'active', 'generating', 'MXN', 'Refund Probe');
update public.place_google set google_name = 'Refund Probe' where place_id = '00000000-0000-4000-8000-000000016199';

-- A paid MX$200 voucher at the place (test), its credit Available.
insert into public.wallet_purchases (id, consumer_id, place_id, amount_cents, currency, status, stripe_account_id,
                                     voucher, bonus_cents, application_fee_cents, stripe_checkout_session_id, created_at)
values ('00000000-0000-4000-8000-0000000d6199', '00000000-0000-4000-8000-0000000a6199',
        '00000000-0000-4000-8000-000000016199', 20000, 'mxn', 'open', 'acct_test_6199',
        'voucher_200', 2000, 1000, 'cs_test_6199', '2026-11-01T10:00:00Z');
do $$ begin
  perform wallet_credit_purchase('00000000-0000-4000-8000-0000000d6199', 'pi_test_6199', now() - interval '1 minute', now() - interval '1 minute');
end $$;

select ok(
  not has_function_privilege('anon', 'public.wallet_refund_begin(uuid, uuid, integer, integer, uuid, boolean)', 'EXECUTE')
    and not has_function_privilege('authenticated', 'public.wallet_refund_begin(uuid, uuid, integer, integer, uuid, boolean)', 'EXECUTE'),
  'client roles cannot claim a refund'
);

create temp table first_claim as
  select wallet_refund_begin('00000000-0000-4000-8000-0000000d6199', null, 5000, 5000, null, false) as j;

select is((select (j ->> 'ok')::boolean from first_claim), true, 'the first claim of a target is granted');
select is((select (j ->> 'tries')::int from first_claim), 0, 'with no failed try before it');

select is(
  wallet_refund_begin('00000000-0000-4000-8000-0000000d6199', null, 5000, 5000, null, false) ->> 'code',
  'refund_in_progress',
  'the same target again (a double tap) is refused'
);
select is(
  (select count(*)::int from public.wallet_refund_attempts where purchase_id = '00000000-0000-4000-8000-0000000d6199'),
  1,
  'and writes no second attempt'
);

select is(
  (wallet_refund_begin('00000000-0000-4000-8000-0000000d6199', null, 5000, 10000, null, false) ->> 'ok')::boolean,
  true,
  'another target is its own claim'
);

update public.wallet_refund_attempts set status = 'failed'
 where id = (select (j ->> 'attempt_id')::uuid from first_claim);
select is(
  (wallet_refund_begin('00000000-0000-4000-8000-0000000d6199', null, 5000, 5000, null, false) ->> 'tries')::int,
  1,
  'a failed attempt frees its target; the retry counts it as a try'
);

select is(
  (wallet_refund_begin('00000000-0000-4000-8000-0000000d6199', null, 7000, 7000, null, true) ->> 'ok')::boolean,
  true,
  'credit all still held passes the spent-credit check'
);

select is(
  wallet_refund_begin(null, null, 5000, 5000, null, false) ->> 'code',
  'bad_input',
  'a claim must name exactly one row'
);

select * from finish();

rollback;
