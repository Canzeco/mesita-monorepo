-- MESITA-7239 — the Commerce agreement comes with US$10,000 of credit.
--
-- What a failure here would cost: a place selling credit its owner never
-- signed for, two US$10,000 lines from one account (a double click, a second
-- signature), or an amount the caller chose.

begin;

create extension if not exists pgtap with schema public;

select plan(17);

insert into auth.users (id, email) values ('00000000-0000-4000-8000-0000000a7239', 'owner-7239@mesita.test');
insert into public.consumers (id) values ('00000000-0000-4000-8000-0000000a7239');
insert into public.places (id, slug, status, content_status, currency, name) values
  ('00000000-0000-4000-8000-000000017239', 'mesita-7239-one', 'active', 'generating', 'MXN', 'Branch One'),
  ('00000000-0000-4000-8000-000000027239', 'mesita-7239-two', 'active', 'generating', 'USD', 'Branch Two');
insert into public.place_members (place_id, consumer_id, role, method) values
  ('00000000-0000-4000-8000-000000017239', '00000000-0000-4000-8000-0000000a7239', 'owner', 'review'),
  ('00000000-0000-4000-8000-000000027239', '00000000-0000-4000-8000-0000000a7239', 'owner', 'review');

create function pg_temp.bring(p_place uuid, p_rate numeric, p_source text) returns jsonb language sql as $$
  select public.place_credit_line_include(p_place, false, p_rate, current_date, p_source,
    '00000000-0000-4000-8000-0000000a7239', 'owner-7239@mesita.test', '203.0.113.7', 'probe/1.0') $$;
create function pg_temp.sign(p_place uuid, p_currency text) returns void language sql as $$
  insert into public.loyalty_cards_contracts (place_id, signed_by, signer_role, terms_version, text_sha256, currency)
  select p_place, '00000000-0000-4000-8000-0000000a7239', 'owner', t.version, t.sha256, p_currency
    from public.credit_account_terms t order by t.seq desc limit 1 $$;

-- ━━━ Service role only ━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━

select ok(
  not has_function_privilege('anon', 'public.place_credit_line_include(uuid, boolean, numeric, date, text, uuid, text, text, text)', 'EXECUTE')
    and not has_function_privilege('authenticated', 'public.place_credit_line_include(uuid, boolean, numeric, date, text, uuid, text, text, text)', 'EXECUTE'),
  'only the Edge Function brings the line');

-- ━━━ Nothing before the signature and Stripe ━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━

-- The Commerce account opens as the place first connects Stripe.
insert into public.place_payment_accounts (place_id, stripe_account_id, livemode, charges_enabled)
  values ('00000000-0000-4000-8000-000000017239', 'acct_test_7239', false, false);
select is(pg_temp.bring('00000000-0000-4000-8000-000000017239', 18.5, 'ecb') ->> 'code', 'needs_contract', 'no signature, no line');
select pg_temp.sign('00000000-0000-4000-8000-000000017239', 'mxn');
select is(pg_temp.bring('00000000-0000-4000-8000-000000017239', 18.5, 'ecb') ->> 'code', 'stripe_not_charging', 'no Stripe, no line');
update public.place_payment_accounts set charges_enabled = true where place_id = '00000000-0000-4000-8000-000000017239';
select is(pg_temp.bring('00000000-0000-4000-8000-000000017239', null, null) ->> 'code', 'bad_request', 'no rate, no line');
select is(pg_temp.bring('00000000-0000-4000-8000-000000017239', 1, 'identity') ->> 'code', 'currency_mismatch', 'pesos are never counted as dollars');
select is((select count(*)::int from public.place_credit_lines where place_id = '00000000-0000-4000-8000-000000017239'), 0, 'and nothing was written');

-- ━━━ The line ━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━

select is((pg_temp.bring('00000000-0000-4000-8000-000000017239', 18.5, 'ecb') - 'line_id'),
  jsonb_build_object('ok', true, 'replay', false, 'limit_after_cents', 18500000), 'US$10,000 at the day''s rate, live at once');
select is((select array[usd_cents::text, local_cents::text, currency, status, terms_version, accepted_by_email, accepted_ip]
             from public.place_credit_lines where place_id = '00000000-0000-4000-8000-000000017239'),
  array['1000000', '18500000', 'mxn', 'approved', 'included-2026-12', 'owner-7239@mesita.test', '203.0.113.7'], 'and who agreed is on the row');
select is((select limit_cents from public.place_credit_room_batch(array['00000000-0000-4000-8000-000000017239'::uuid], false)), 18500000::bigint,
  'the place can sell that much');
select throws_ok($$ update public.place_credit_lines set local_cents = 99999999 where place_id = '00000000-0000-4000-8000-000000017239' $$,
  '23514', null, 'the amount never moves');

-- ━━━ One, for ever ━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━

select is(pg_temp.bring('00000000-0000-4000-8000-000000017239', 20, 'ecb') ->> 'replay', 'true', 'a second click answers the line on record');
select is(pg_temp.bring('00000000-0000-4000-8000-000000017239', null, null) ->> 'replay', 'true', 'and needs no rate to');
select public.admin_decide_credit_line((select id from public.place_credit_lines where place_id = '00000000-0000-4000-8000-000000017239'),
  'end', 'Probe', '00000000-0000-4000-8000-0000000a7239');
select is(pg_temp.bring('00000000-0000-4000-8000-000000017239', 20, 'ecb') ->> 'replay', 'true', 'a line Mesita ended does not come back by signing');
select is(public.place_credit_limit('00000000-0000-4000-8000-000000017239', false), 0::bigint, 'and sells nothing');
select throws_ok($$
  insert into public.place_credit_lines (place_id, livemode, request_id, usd_cents, currency, fx_rate, fx_date, fx_source, local_cents,
    fee_min_bps, fee_max_bps, fee_bps, terms_version, text_sha256, status, signed_by, signed_at)
  select place_id, livemode, gen_random_uuid(), usd_cents, currency, fx_rate, fx_date, fx_source, local_cents,
    fee_min_bps, fee_max_bps, fee_bps, terms_version, text_sha256, 'pending', signed_by, now()
    from public.place_credit_lines where place_id = '00000000-0000-4000-8000-000000017239' $$,
  '23505', null, 'nor is a second one stored by any other hand');

-- ━━━ Each branch has its own ━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━

insert into public.place_payment_accounts (place_id, stripe_account_id, livemode, charges_enabled)
  values ('00000000-0000-4000-8000-000000027239', 'acct_test_7239b', false, true);
select pg_temp.sign('00000000-0000-4000-8000-000000027239', 'usd');
select is((pg_temp.bring('00000000-0000-4000-8000-000000027239', 1, 'identity') ->> 'limit_after_cents')::bigint, 1000000::bigint,
  'the same owner''s other branch gets its own US$10,000');
select is(public.place_credit_limit('00000000-0000-4000-8000-000000017239', false), 0::bigint, 'and the first is untouched');

select * from finish();
rollback;
