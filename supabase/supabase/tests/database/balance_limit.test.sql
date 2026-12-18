-- MESITA-7407 — The balance limit: requested, approved by Mesita, live once
-- Stripe takes payments too, and it only grows.
--
-- What a failure here would cost: a place selling before Mesita approved it or
-- before its Stripe account takes payments, a raise that counts the part it
-- already had twice, a limit that comes with the signature alone, or the
-- record of who accepted the terms rewritten after the fact.

begin;

create extension if not exists pgtap with schema public;

select plan(17);

insert into auth.users (id, email) values ('00000000-0000-4000-8000-0000000a7407', 'owner-7407@mesita.test');
insert into public.consumers (id) values ('00000000-0000-4000-8000-0000000a7407');
insert into public.places (id, slug, status, content_status, currency, name) values
  ('00000000-0000-4000-8000-000000017407', 'mesita-7407-limit', 'active', 'generating', 'MXN', 'Limit Probe');
-- The Commerce account opens with it; Stripe does not take payments yet.
insert into public.place_payment_accounts (place_id, stripe_account_id, livemode, charges_enabled)
  values ('00000000-0000-4000-8000-000000017407', 'acct_test_7407', false, false);

create function pg_temp.request(p_usd bigint, p_from bigint, p_local bigint, p_signed_at timestamptz) returns uuid language sql as $$
  insert into public.place_credit_lines (place_id, livemode, request_id, usd_cents, raises_from_usd_cents, currency, fx_rate, fx_date,
                                         fx_source, local_cents, fee_min_bps, fee_max_bps, fee_bps, terms_version, text_sha256, status,
                                         signed_by, signed_by_email, signed_at, request_ip, request_user_agent)
  values ('00000000-0000-4000-8000-000000017407', false, gen_random_uuid(), p_usd, p_from, 'mxn', 17, current_date, 'ecb', p_local,
          500, 500, 500, 'balance-2026-12', (select sha256 from public.credit_terms where version = 'balance-2026-12'), 'pending',
          '00000000-0000-4000-8000-0000000a7407', 'owner-7407@mesita.test', p_signed_at, '203.0.113.7', 'probe/1.0')
  returning id $$;
create function pg_temp.decide(p_line uuid, p_action text, p_note text default null) returns jsonb language sql as $$
  select public.admin_decide_credit_line(p_line, p_action, p_note, '00000000-0000-4000-8000-0000000a7407') $$;
create function pg_temp.live(p_line uuid, p_rate numeric, p_local bigint) returns jsonb language sql as $$
  select public.place_credit_line_accept(p_line, '00000000-0000-4000-8000-000000017407', false, p_rate, current_date, 'ecb', p_local,
    'balance-2026-12', '00000000-0000-4000-8000-0000000a7407', 'owner-7407@mesita.test', '203.0.113.7', 'probe/1.0') $$;
create function pg_temp.limit_cents() returns bigint language sql as $$
  select public.place_credit_limit('00000000-0000-4000-8000-000000017407', false) $$;

-- ━━━ The texts ━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━

select ok((select text not like '%US$%' and text not like '%10,000%' from public.credit_account_terms order by seq desc limit 1),
  'the agreement names no amount');
select ok((select count(*) = 1 from public.credit_terms where version = 'balance-2026-12' and sha256 = encode(sha256(convert_to(text, 'UTF8')), 'hex')),
  'the balance limit terms are stored with their own sha256');

-- ━━━ The signature brings nothing ━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━

select is(public.place_credit_line_include('00000000-0000-4000-8000-000000017407', false, 17, current_date, 'ecb',
    '00000000-0000-4000-8000-0000000a7407', null, null, null) ->> 'code', 'requests_closed', 'no limit comes with the Commerce account');

-- ━━━ Approved before Stripe: approved, not live ━━━━━━━━━━━━━━━━━━━━━━━━━━━━━

create temp table l1 as select pg_temp.request(100000, 0, 1700000, now() - interval '2 days') as id;
select is(pg_temp.decide((select id from l1), 'approve') - 'line_id' - 'place_id',
  jsonb_build_object('ok', true, 'limit_before_cents', 0, 'limit_after_cents', 0), 'Mesita approves before Stripe is ready, and nothing can be sold');
select is(pg_temp.live((select id from l1), 18, 1800000) ->> 'code', 'stripe_not_charging', 'it does not go live before Stripe');
select is(pg_temp.limit_cents(), 0::bigint, 'the limit is still zero');
update public.place_payment_accounts set charges_enabled = true where place_id = '00000000-0000-4000-8000-000000017407';
select is(pg_temp.live((select id from l1), 18, 1800000) ->> 'limit_after_cents', '1800000', 'Stripe ready: it goes live at that day''s rate');
select is(pg_temp.live((select id from l1), 20, 2000000) ->> 'replay', 'true', 'asked twice, it goes live once');

-- ━━━ A higher limit adds the increase alone ━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━

create temp table l2 as select pg_temp.request(1000000, 100000, 15300000, now() - interval '1 day') as id;
select pg_temp.decide((select id from l2), 'approve');
select is(pg_temp.limit_cents(), 1800000::bigint, 'the limit stands while the raise waits');
select is(pg_temp.live((select id from l2), 19, 17100000) ->> 'limit_after_cents', '18900000',
  'US$9,000 more at the new rate; the first US$1,000 keeps its own');

-- ━━━ It never goes down ━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━

select is(pg_temp.decide((select id from l2), 'end', 'Too much') ->> 'code', 'bad_request', 'nobody ends a limit');
create temp table l3 as select pg_temp.request(10000000, 1000000, 171000000, now()) as id;
select is(pg_temp.decide((select id from l3), 'reject', 'Not yet') ->> 'ok', 'true', 'a higher one can be refused');
select is(pg_temp.limit_cents(), 18900000::bigint, 'and the limit it had stays');

-- ━━━ The record of the request is frozen ━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━

select throws_ok($$update public.place_credit_lines set raises_from_usd_cents = 0 where id = (select id from l2)$$, '23514', null,
  'the limit it started from never changes');
select throws_ok($$update public.place_credit_lines set request_ip = '198.51.100.1' where id = (select id from l2)$$, '23514', null,
  'nor where it was sent from');
select throws_ok($$select pg_temp.request(100000, 100000, 1, now())$$, '23514', null, 'a raise is always above what it starts from');
select ok((select (l ->> 'raises_from_usd_cents')::bigint = 100000 from jsonb_array_elements(public.admin_credit_lines(false) -> 'lines') l
            where l ->> 'id' = (select id::text from l2)), 'Admin reads the limit a request starts from');

select * from finish();
rollback;
