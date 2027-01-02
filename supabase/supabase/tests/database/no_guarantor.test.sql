-- MESITA-8238 — the guarantor is gone, and a place sells without one.
--
-- What a failure here would cost: a stored text that switches on a signature
-- no screen can give; a balance limit that is no longer approved or never
-- goes live; a place with a signed agreement that stops selling; or a new
-- owner selling before they sign.

begin;

create extension if not exists pgtap with schema public;

select plan(15);

insert into auth.users (id, email, phone, phone_confirmed_at) values
  ('00000000-0000-4000-8000-0000000a7125', 'owner-7125@mesita.test', null, null),
  ('00000000-0000-4000-8000-0000000b7125', 'owner2-7125@mesita.test', null, null),
  ('00000000-0000-4000-8000-0000000e7125', null, '525500007126', now());
insert into public.consumers (id) values
  ('00000000-0000-4000-8000-0000000a7125'), ('00000000-0000-4000-8000-0000000b7125'),
  ('00000000-0000-4000-8000-0000000e7125') on conflict do nothing;
insert into public.places (id, slug, status, content_status, currency, name) values
  ('00000000-0000-4000-8000-000000007125', 'mesita-7125-partner', 'active', 'generating', 'MXN', 'Partner Probe');
insert into public.place_members (place_id, consumer_id, role, method) values
  ('00000000-0000-4000-8000-000000007125', '00000000-0000-4000-8000-0000000a7125', 'owner', 'review');
insert into public.place_payment_accounts (place_id, stripe_account_id, livemode, charges_enabled)
  values ('00000000-0000-4000-8000-000000007125', 'acct_test_7125', false, true);

create function pg_temp.hash(p text) returns text language sql as $$ select encode(sha256(convert_to(p, 'UTF8')), 'hex') $$;
create function pg_temp.owner_signs(p_by uuid) returns uuid language sql as $$
  select public.loyalty_cards_contract_resign('00000000-0000-4000-8000-000000007125', 'mxn', p_by, 'x@example.com', 'owner',
    (select version from public.credit_account_terms order by seq desc limit 1),
    (select sha256 from public.credit_account_terms order by seq desc limit 1), null, null); $$;
create function pg_temp.request() returns uuid language sql as $$
  insert into public.place_credit_lines (place_id, livemode, request_id, usd_cents, currency, fx_rate, fx_date,
                                         fx_source, local_cents, fee_min_bps, fee_max_bps, fee_bps,
                                         terms_version, text_sha256, status, signed_by, signed_by_email)
  values ('00000000-0000-4000-8000-000000007125', false, gen_random_uuid(), 100000, 'mxn', 17, current_date,
          'ecb', 1700000, 0, 0, 0,
          'credit-2026-12-2', (select sha256 from public.credit_terms where version = 'credit-2026-12-2'),
          'pending', '00000000-0000-4000-8000-0000000a7125', 'owner-7125@mesita.test')
  returning id $$;
create function pg_temp.answer(p jsonb) returns text language sql as $$ select coalesce(p ->> 'code', 'ok') $$;
create function pg_temp.approve(p_line uuid) returns text language sql as $$
  select pg_temp.answer(public.admin_decide_credit_line(p_line, 'approve', null, '00000000-0000-4000-8000-0000000a7125', 'standard')) $$;
create function pg_temp.accept(p_line uuid) returns text language sql as $$
  select pg_temp.answer(public.place_credit_line_accept(p_line, '00000000-0000-4000-8000-000000007125', false, 18, current_date,
    'ecb', 1800000, 'credit-2026-12-2', '00000000-0000-4000-8000-0000000a7125', 'owner-7125@mesita.test', '203.0.113.7', 'probe/1.0')) $$;
create function pg_temp.grant_line() returns text language sql as $$
  select pg_temp.answer(public.admin_grant_credit_line('00000000-0000-4000-8000-000000007125', false, 5000, 'probe',
    '00000000-0000-4000-8000-0000000a7125', 'staff@mesita.test', 'standard')) $$;
create function pg_temp.room() returns bigint language sql as $$
  select limit_cents from public.place_credit_room_batch(array['00000000-0000-4000-8000-000000007125'::uuid], false) $$;
create function pg_temp.buy() returns text language sql as $$
  select pg_temp.answer(public.wallet_open_purchase(jsonb_build_object(
    'consumer_id', '00000000-0000-4000-8000-0000000e7125', 'place_id', '00000000-0000-4000-8000-000000007125',
    'amount_cents', 20000, 'bonus_cents', 0, 'currency', 'mxn', 'livemode', false, 'request_id', gen_random_uuid(),
    'stripe_account_id', 'acct_test_7125', 'voucher', 'voucher_200', 'application_fee_cents', 0), '[]'::jsonb, null)) $$;
create function pg_temp.awaiting() returns integer language sql as $$
  select count(*)::int from public.places_awaiting_signature(array['00000000-0000-4000-8000-000000007125'::uuid]) $$;

-- ━━━ No text can ask for a guarantor ━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━

select throws_ok($$ insert into public.credit_account_terms (version, text, sha256, created_by, requires_guarantor)
  values ('probe-8238', 'Probe text.', pg_temp.hash('Probe text.'), 'MESITA-8238', true) $$, '23514', null, 'a text that asks for one is refused');
select is((select version || '|' || sha256 from public.credit_account_terms order by seq desc limit 1),
  'package-2026-12-4|9b3139b037b9a9b09f1e6169259e9b177ccd291eef4494d689e52427bd54c049', 'and the live text is the same');

-- ━━━ The owner's signature is enough ━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━

select pg_temp.owner_signs('00000000-0000-4000-8000-0000000a7125');
create temp table l1 as select pg_temp.request() as id;
select is(pg_temp.approve((select id from l1)), 'ok', 'a limit is approved');
select is(pg_temp.accept((select id from l1)), 'ok', 'and accepted');
select is((select status from public.place_credit_lines where id = (select id from l1)), 'approved', 'so it is live');
select is(pg_temp.grant_line(), 'ok', 'and one is granted');
select is(pg_temp.room(), 1805000::bigint, 'both sell');
select is(pg_temp.awaiting(), 0, 'no signature is missing');
select is(pg_temp.buy(), 'ok', 'a guest buys a voucher');
-- A second one like it would read as a double tap.
update public.wallet_purchases set status = 'failed' where place_id = '00000000-0000-4000-8000-000000007125';
select ok(not exists (select 1 from jsonb_array_elements(public.admin_credit_lines(false) -> 'lines') l where l ? 'guarantors')
  and exists (select 1 from jsonb_array_elements(public.admin_credit_lines(false) -> 'lines') l where l ->> 'id' = (select id from l1)::text),
  'Admin reads the limit and no guarantor');

-- ━━━ A new owner still signs before selling ━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━

update public.place_members set revoked_at = now()
 where place_id = '00000000-0000-4000-8000-000000007125' and role = 'owner' and revoked_at is null;
insert into public.place_members (place_id, consumer_id, role, method)
values ('00000000-0000-4000-8000-000000007125', '00000000-0000-4000-8000-0000000b7125', 'owner', 'review');
select is(pg_temp.room() || '|' || pg_temp.awaiting(), '0|1', 'no room until the new owner signs');
select is(pg_temp.buy(), 'place_cap', 'in the purchase lock too');
select public.place_payment_account_confirm('00000000-0000-4000-8000-000000007125', '00000000-0000-4000-8000-0000000b7125', false);
select pg_temp.owner_signs('00000000-0000-4000-8000-0000000b7125');
select is(pg_temp.room() || '|' || pg_temp.awaiting(), '1805000|0', 'the signature alone opens it again');
select is(pg_temp.buy(), 'ok', 'and it sells');

select is((select count(*)::int from pg_proc p where p.pronamespace = 'public'::regnamespace and p.proname = 'places_awaiting_signature'
            and (has_function_privilege('anon', p.oid, 'EXECUTE') or has_function_privilege('authenticated', p.oid, 'EXECUTE'))), 0,
  'no client reads who has not signed');

select * from finish();
rollback;
