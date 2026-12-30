-- MESITA-7125 — a guarantor signs the Partner agreement with the company.
--
-- What a failure here would cost: a place that signed today's text asked for
-- something new, or stopped (the requirement must travel with the text); a
-- credit line live with nobody but the company behind it; a signature changed,
-- deleted, moved to another account or counted under a text it never saw; an
-- old link that still signs.

begin;

create extension if not exists pgtap with schema public;

select plan(57);

insert into auth.users (id, email, phone, phone_confirmed_at) values
  ('00000000-0000-4000-8000-0000000a7125', 'owner-7125@mesita.test', null, null),
  ('00000000-0000-4000-8000-0000000b7125', 'owner2-7125@mesita.test', null, null),
  ('00000000-0000-4000-8000-0000000c7125', null, '525500007125', now()),
  ('00000000-0000-4000-8000-0000000d7125', 'apple-7125@mesita.test', null, null),
  ('00000000-0000-4000-8000-0000000e7125', null, '525500007126', now());
insert into public.consumers (id) values
  ('00000000-0000-4000-8000-0000000a7125'), ('00000000-0000-4000-8000-0000000b7125'), ('00000000-0000-4000-8000-0000000c7125'),
  ('00000000-0000-4000-8000-0000000d7125'), ('00000000-0000-4000-8000-0000000e7125') on conflict do nothing;
insert into public.places (id, slug, status, content_status, currency, name) values
  ('00000000-0000-4000-8000-000000007125', 'mesita-7125-guarantor', 'active', 'generating', 'MXN', 'Guarantor Probe');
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
create function pg_temp.invite(p_by uuid, p_key text) returns text language sql as $$
  select pg_temp.answer(public.commerce_guarantor_invite('00000000-0000-4000-8000-000000007125', p_by, 'Ana Owner', pg_temp.hash(p_key))) $$;
create function pg_temp.sign(p_key text, p_by uuid, p_name text default 'Gabriel  Garante Ruiz', p_email text default null, p_terms text default null)
returns text language sql as $$
  select pg_temp.answer(public.commerce_guarantor_sign(pg_temp.hash(p_key), p_by, p_name, p_email,
    coalesce(p_terms, (select version from public.credit_account_terms order by seq desc limit 1)), '203.0.113.9', 'probe/2.0')) $$;
create function pg_temp.state() returns text language sql as $$
  select public.commerce_guarantor_state('00000000-0000-4000-8000-000000007125') ->> 'state' $$;
create function pg_temp.room() returns bigint language sql as $$
  select limit_cents from public.place_credit_room_batch(array['00000000-0000-4000-8000-000000007125'::uuid], false) $$;
create function pg_temp.buy() returns text language sql as $$
  select pg_temp.answer(public.wallet_open_purchase(jsonb_build_object(
    'consumer_id', '00000000-0000-4000-8000-0000000e7125', 'place_id', '00000000-0000-4000-8000-000000007125',
    'amount_cents', 20000, 'bonus_cents', 0, 'currency', 'mxn', 'livemode', false, 'request_id', gen_random_uuid(),
    'stripe_account_id', 'acct_test_7125', 'voucher', 'voucher_200', 'application_fee_cents', 0), '[]'::jsonb, null)) $$;

-- ━━━ Edge Functions only ━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━

select ok((select relrowsecurity from pg_class where oid = 'public.commerce_guarantors'::regclass)
  and not exists (select 1 from pg_policies where tablename = 'commerce_guarantors')
  and not has_table_privilege('anon', 'public.commerce_guarantors', 'SELECT')
  and not has_table_privilege('authenticated', 'public.commerce_guarantors', 'SELECT'), 'clients read no guarantor');
select ok(not has_table_privilege('service_role', 'public.commerce_guarantors', 'INSERT')
  and not has_table_privilege('service_role', 'public.commerce_guarantors', 'UPDATE')
  and not has_table_privilege('service_role', 'public.commerce_guarantors', 'DELETE'), 'and an Edge Function writes only through the two doors');
select is((select count(*)::int from pg_proc p where p.pronamespace = 'public'::regnamespace
            and (p.proname like 'commerce\_guarantor\_%' or p.proname = 'places_awaiting_signature')
            and (has_function_privilege('anon', p.oid, 'EXECUTE') or has_function_privilege('authenticated', p.oid, 'EXECUTE')
                 or not has_function_privilege('service_role', p.oid, 'EXECUTE'))), 0, 'every door is the service role''s alone');

-- ━━━ Today's text: nothing changed ━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━

select is((select count(*)::int from public.credit_account_terms where requires_guarantor), 0, 'no stored text asks for a guarantor');
select is((select version || '|' || sha256 from public.credit_account_terms order by seq desc limit 1),
  'package-2026-12-4|9b3139b037b9a9b09f1e6169259e9b177ccd291eef4494d689e52427bd54c049', 'and the live text names no amount (MESITA-7407)');
select throws_ok($$ update public.credit_account_terms set requires_guarantor = true $$, '55000', null,
  'a stored text never starts to ask for one');
select pg_temp.owner_signs('00000000-0000-4000-8000-0000000a7125');
select is(pg_temp.state(), 'not_required', 'the owner is asked for nothing');
select is(pg_temp.invite('00000000-0000-4000-8000-0000000a7125', 'k0'), 'not_required', 'and there is no link to make');
create temp table l1 as select pg_temp.request() as id;
select is(pg_temp.approve((select id from l1)), 'ok', 'a line is approved with no guarantor');
select is(pg_temp.accept((select id from l1)), 'ok', 'and accepted');
select is(pg_temp.grant_line(), 'ok', 'and one is granted');
select is(pg_temp.room(), 1805000::bigint, 'both sell');
select is((select count(*)::int from public.places_awaiting_signature(array['00000000-0000-4000-8000-000000007125'::uuid])), 0, 'no signature is missing');

-- ━━━ A text that asks for one ━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━

insert into public.credit_account_terms (version, text, sha256, created_by, requires_guarantor)
values ('probe-7125-1', 'Probe text one.', pg_temp.hash('Probe text one.'), 'MESITA-7125', true);
select is(pg_temp.room(), 1805000::bigint, 'a place on the old text keeps selling on the lines it has');
create temp table l2 as select pg_temp.request() as id;
select is(pg_temp.approve((select id from l2)), 'needs_guarantor', 'a new line is not approved');
select is(pg_temp.grant_line(), 'needs_guarantor', 'nor granted');
select is(pg_temp.state(), 'needs_contract', 'the owner signs the new text first');
select is(pg_temp.invite('00000000-0000-4000-8000-0000000a7125', 'k1'), 'needs_contract', 'before any link');
select pg_temp.owner_signs('00000000-0000-4000-8000-0000000a7125');
select is(pg_temp.state(), 'none', 'then the guarantor is next');
select is(pg_temp.approve((select id from l2)), 'needs_guarantor', 'the owner''s signature alone approves nothing');
select is(pg_temp.room(), 0::bigint, 'and sells no new credit');
select is(pg_temp.buy(), 'place_cap', 'in the purchase lock too');
select is((select count(*)::int from public.places_awaiting_signature(array['00000000-0000-4000-8000-000000007125'::uuid])), 1, 'the guest''s screens read the same');

-- ━━━ The link ━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━

select is(pg_temp.invite('00000000-0000-4000-8000-0000000c7125', 'k1'), 'not_owner', 'only the owner makes it');
select is(pg_temp.invite('00000000-0000-4000-8000-0000000a7125', 'k1'), 'ok', 'the owner does');
select is(pg_temp.invite('00000000-0000-4000-8000-0000000a7125', 'k2'), 'ok', 'and replaces it');
select is((select count(*)::int from public.commerce_guarantors), 1, 'one account, one guarantor');
select is(pg_temp.state(), 'invited', 'the owner waits');
select is(public.commerce_guarantor_link(pg_temp.hash('k1')), null::jsonb, 'the old link opens nothing');
select is(pg_temp.sign('k1', '00000000-0000-4000-8000-0000000c7125'), 'gone', 'and signs nothing');
select is((select concat_ws('|', l ->> 'state', l ->> 'place_name', l ->> 'asked_by', l ->> 'text') from public.commerce_guarantor_link(pg_temp.hash('k2')) l),
  'open|Guarantor Probe|Ana Owner|Probe text one.', 'the new one says who asks, for which place, and the text');

-- ━━━ The signature ━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━

select is(pg_temp.sign('k2', '00000000-0000-4000-8000-0000000d7125'), 'needs_phone', 'a person with no proven phone does not sign');
select is(pg_temp.sign('k2', '00000000-0000-4000-8000-0000000c7125', 'Gabriel'), 'bad_name', 'nor with half a name');
select is(pg_temp.sign('k2', '00000000-0000-4000-8000-0000000c7125', 'Gabriel Garante', 'nope'), 'bad_email', 'nor with a broken email');
select is(pg_temp.sign('k2', '00000000-0000-4000-8000-0000000c7125', 'Gabriel Garante', null, 'package-2026-12'), 'terms_changed', 'nor a text the owner did not sign');
select is(pg_temp.approve((select id from l2)), 'needs_guarantor', 'so nothing is approved yet');
select is(pg_temp.sign('k2', '00000000-0000-4000-8000-0000000c7125', p_email => 'Gabriel@Example.com'), 'ok', 'the guarantor signs');
select is((select concat_ws('|', legal_name, phone, email, terms_version, text_sha256 = pg_temp.hash('Probe text one.'), signed_at is not null, ip, user_agent, consumer_id)
             from public.commerce_guarantors),
  'Gabriel Garante Ruiz|+525500007125|gabriel@example.com|probe-7125-1|t|t|203.0.113.9|probe/2.0|00000000-0000-4000-8000-0000000c7125',
  'with the whole evidence');
select is(pg_temp.sign('k2', '00000000-0000-4000-8000-0000000c7125'), 'ok', 'a second tap answers the same signature');
select is(pg_temp.sign('k2', '00000000-0000-4000-8000-0000000e7125'), 'already_signed', 'the used link signs for nobody else');
select is(pg_temp.invite('00000000-0000-4000-8000-0000000a7125', 'k3'), 'already_signed', 'and no new link replaces it');
select is(pg_temp.state(), 'signed', 'the owner reads Signed');
select is(pg_temp.room(), 1805000::bigint, 'the lines sell again');
select is(pg_temp.approve((select id from l2)), 'ok', 'the new one is approved');
select is(pg_temp.accept((select id from l2)), 'ok', 'and accepted');

-- ━━━ Never changed ━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━

select throws_ok($$ update public.commerce_guarantors set legal_name = 'Other Person' $$, '23514', null, 'a signature is never edited');
select throws_ok($$ delete from public.commerce_guarantors $$, '55000', null, 'nor deleted');
select throws_ok($$ truncate public.commerce_guarantors $$, '55000', null, 'nor truncated');
delete from public.consumers where id = '00000000-0000-4000-8000-0000000c7125';
delete from auth.users where id = '00000000-0000-4000-8000-0000000c7125';
select is((select legal_name from public.commerce_guarantors), 'Gabriel Garante Ruiz', 'and it outlives the person''s Mesita account');

-- ━━━ A new owner, a new text ━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━

update public.place_members set revoked_at = now()
 where place_id = '00000000-0000-4000-8000-000000007125' and role = 'owner' and revoked_at is null;
insert into public.place_members (place_id, consumer_id, role, method)
values ('00000000-0000-4000-8000-000000007125', '00000000-0000-4000-8000-0000000b7125', 'owner', 'review');
select public.place_payment_account_confirm('00000000-0000-4000-8000-000000007125', '00000000-0000-4000-8000-0000000b7125', false);
create temp table l3 as select pg_temp.request() as id;
select is(pg_temp.approve((select id from l3)), 'needs_guarantor', 'the former owner''s guarantor does not count for a new owner');
select pg_temp.owner_signs('00000000-0000-4000-8000-0000000b7125');
select is(pg_temp.state() || '|' || pg_temp.room(), 'none|0', 'who signs, and needs a guarantor again before selling');
select is(pg_temp.invite('00000000-0000-4000-8000-0000000b7125', 'k4'), 'ok', 'the new owner makes a link of their own');
insert into public.credit_account_terms (version, text, sha256, created_by, requires_guarantor)
values ('probe-7125-2', 'Probe text two.', pg_temp.hash('Probe text two.'), 'MESITA-7125', true);
select is(pg_temp.sign('k4', '00000000-0000-4000-8000-0000000e7125'), 'gone', 'a link made for an older text signs nothing');
select is(pg_temp.approve((select id from l3)), 'needs_guarantor', 'and no signature counts under a text it never saw');
select throws_ok($$ update public.place_credit_lines set status = 'approved', decided_at = now() where id = (select id from l3) $$,
  '23514', null, 'a direct write is refused as well');
select is((select string_agg(g ->> 'state' || ',' || (g ->> 'live'), '|' order by g ->> 'state')
             from jsonb_array_elements(public.admin_credit_lines(false) -> 'lines') l, jsonb_array_elements(l -> 'guarantors') g
            where l ->> 'id' = (select id from l3)::text),
  'invited,true|signed,false', 'Admin reads both, with the one that stands');
select throws_ok($$ update public.commerce_guarantors set commerce_account_id = gen_random_uuid() where signed_at is null $$,
  '23514', null, 'a link never moves to another account');

select * from finish();
rollback;
