-- MESITA-6751 (6702 B) — a credit line is live only after the owner accepts
-- it, and its amount is fixed in the place's currency on acceptance day.
--
-- What a failure here would cost: a place selling credit on a line its owner
-- never agreed to (an approved line counting before the click), an amount or
-- a rate that moves after the owner accepted it, or an acceptance rewritten
-- after the fact, which is the legal record of the click.

begin;

create extension if not exists pgtap with schema public;

select plan(21);

insert into auth.users (id, email) values ('00000000-0000-4000-8000-0000000a6751', 'owner-6751@mesita.test');
insert into public.consumers (id) values ('00000000-0000-4000-8000-0000000a6751');
insert into public.places (id, slug, status, content_status, currency, name) values
  ('00000000-0000-4000-8000-000000016751', 'mesita-6751-accept', 'active', 'generating', 'MXN', 'Accept Probe');
insert into public.place_payment_accounts (place_id, stripe_account_id, livemode, charges_enabled)
  values ('00000000-0000-4000-8000-000000016751', 'acct_test_6751', false, true);

-- A request as business-credit-line-request writes it: the rate of the
-- request day is a quote, not the line's.
create or replace function pg_temp.request(p_signed_at timestamptz)
returns uuid language sql as $$
  insert into public.place_credit_lines (place_id, livemode, request_id, usd_cents, currency, fx_rate, fx_date,
                                         fx_source, local_cents, fee_min_bps, fee_max_bps, fee_bps,
                                         terms_version, text_sha256, status, signed_by, signed_by_email, signed_at)
  values ('00000000-0000-4000-8000-000000016751', false, gen_random_uuid(), 100000, 'mxn', 17, current_date - 10,
          'ecb', 1700000, 0, 0, 0,
          'credit-2026-12-2', (select sha256 from public.credit_terms where version = 'credit-2026-12-2'),
          'pending', '00000000-0000-4000-8000-0000000a6751', 'owner-6751@mesita.test', p_signed_at)
  returning id
$$;

create or replace function pg_temp.accept(p_line uuid, p_rate numeric, p_local bigint)
returns jsonb language sql as $$
  select public.place_credit_line_accept(p_line, '00000000-0000-4000-8000-000000016751', false, p_rate, current_date,
                                         'ecb', p_local, 'credit-2026-12-2', '00000000-0000-4000-8000-0000000a6751',
                                         'owner-6751@mesita.test', '203.0.113.7', 'probe/1.0')
$$;

create or replace function pg_temp.limit_cents() returns bigint language sql as $$
  select public.place_credit_limit('00000000-0000-4000-8000-000000016751', false)
$$;

create or replace function pg_temp.buy(p_request uuid, p_cents int) returns text language sql as $$
  select coalesce(public.wallet_open_purchase(
    jsonb_build_object('consumer_id', '00000000-0000-4000-8000-0000000a6751', 'place_id', '00000000-0000-4000-8000-000000016751',
      'amount_cents', p_cents, 'currency', 'mxn', 'livemode', false, 'stripe_account_id', 'acct_test_6751',
      'voucher', 'voucher_1000', 'bonus_cents', 0, 'application_fee_cents', 0,
      'request_id', p_request, 'pay_source', 'card'),
    '[]'::jsonb, null) ->> 'code', 'ok')
$$;

-- ━━━ Service role only ━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━

select ok(
  not has_function_privilege('anon', 'public.place_credit_line_accept(uuid, uuid, boolean, numeric, date, text, bigint, text, uuid, text, text, text)', 'EXECUTE')
    and not has_function_privilege('authenticated', 'public.place_credit_line_accept(uuid, uuid, boolean, numeric, date, text, bigint, text, uuid, text, text, text)', 'EXECUTE'),
  'only the Edge Function accepts a line');

-- ━━━ Pending: nothing to accept ━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━

create temp table l1 as select pg_temp.request(now() - interval '2 days') as id;
select is(pg_temp.accept((select id from l1), 18, 1800000) ->> 'code', 'not_approved',
  'a request Mesita has not approved cannot be accepted');
select throws_ok(
  $$update public.place_credit_lines set accepted_at = now() where id = (select id from l1)$$,
  '23514', null, 'nor stamped accepted by hand');

-- ━━━ Approved, not accepted: no capacity ━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━

select is(public.admin_decide_credit_line((select id from l1), 'approve', null, '00000000-0000-4000-8000-0000000a6751') ->> 'limit_after_cents',
  '0', 'approving adds nothing to the limit');
select is(pg_temp.limit_cents(), 0::bigint, 'an approved line waiting for the owner is not live');
select is((select count(*)::int from public.place_credit_line_chain('00000000-0000-4000-8000-000000016751', false)), 0,
  'and is not in the chain');
select is(pg_temp.buy('00000000-0000-4000-8000-0000000b6751', 1000), 'place_cap',
  'so no guest can buy credit on it');
select throws_ok(
  $$update public.place_credit_lines set local_cents = 1 where id = (select id from l1)$$,
  '23514', null, 'its amount moves only in the accepting update');

-- ━━━ Accepting fixes the rate of the day ━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━

select is(pg_temp.accept((select id from l1), 18.5, 1850000) - 'line_id',
  jsonb_build_object('ok', true, 'replay', false, 'limit_before_cents', 0, 'limit_after_cents', 1850000),
  'the owner accepts: the line is live at the local amount of the day');
select is(
  (select array[fx_rate::text, fx_date::text, local_cents::text, terms_version] from public.place_credit_lines where id = (select id from l1)),
  array['18.50000000', current_date::text, '1850000', 'credit-2026-12-2'],
  'the rate, its date and the local amount are the acceptance day''s, not the request''s');
select is(
  (select array[accepted_by::text, accepted_by_email, accepted_ip, accepted_user_agent, (accepted_at is not null)::text]
     from public.place_credit_lines where id = (select id from l1)),
  array['00000000-0000-4000-8000-0000000a6751', 'owner-6751@mesita.test', '203.0.113.7', 'probe/1.0', 'true'],
  'the click is recorded: who, from where, when');
select is(pg_temp.buy('00000000-0000-4000-8000-0000000c6751', 1000), 'ok', 'guests can buy now');

-- ━━━ Frozen after acceptance ━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━

select is(pg_temp.accept((select id from l1), 20, 2000000) ->> 'replay', 'true',
  'a second click answers the acceptance on record');
select is((select local_cents from public.place_credit_lines where id = (select id from l1)), 1850000::bigint,
  'and changes nothing');
select throws_ok(
  $$update public.place_credit_lines set fx_rate = 20, local_cents = 2000000 where id = (select id from l1)$$,
  '23514', null, 'the accepted rate and amount never change');
select throws_ok(
  $$update public.place_credit_lines set accepted_at = now() + interval '1 day' where id = (select id from l1)$$,
  '23514', null, 'nor does the acceptance');
select throws_ok(
  $$update public.place_credit_lines set accepted_ip = '198.51.100.1' where id = (select id from l1)$$,
  '23514', null, 'nor its record');

-- ━━━ An ended approval cannot be accepted ━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━

create temp table l2 as select pg_temp.request(now() - interval '1 day') as id;
select public.admin_decide_credit_line((select id from l2), 'approve', null, '00000000-0000-4000-8000-0000000a6751');
select public.admin_decide_credit_line((select id from l2), 'end', 'Owner never accepted', '00000000-0000-4000-8000-0000000a6751');
select is(pg_temp.accept((select id from l2), 18, 1800000) ->> 'code', 'not_approved',
  'staff ended the approval: the owner can no longer accept it');

-- ━━━ Another place's line is not found ━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━

select is(
  public.place_credit_line_accept((select id from l1), '00000000-0000-4000-8000-00000000ffff', false, 18, current_date, 'ecb',
                                  1800000, 'credit-2026-12-2', '00000000-0000-4000-8000-0000000a6751', null, null, null) ->> 'code',
  'not_found', 'a line is accepted only through its own place');

-- ━━━ A granted line is Mesita's own: accepted at birth ━━━━━━━━━━━━━━━━━━━━━━

create temp table g as
  select (public.admin_grant_credit_line('00000000-0000-4000-8000-000000016751', false, 500000, 'Pilot',
                                         '00000000-0000-4000-8000-0000000a6751', null) ->> 'line_id')::uuid as id;
select isnt((select accepted_at from public.place_credit_lines where id = (select id from g)), null,
  'a granted line is accepted when it is granted');
select is(pg_temp.limit_cents(), 2350000::bigint, 'and counts at once');

select * from finish();
rollback;
