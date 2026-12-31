-- MESITA-7108 — Commerce after a handover, and the place's other Stripe
-- accounts:
--   · a new owner pauses card sales: charges_enabled reads false, whatever
--     Stripe reports meanwhile, until that owner confirms the account or
--     their own one is promoted;
--   · the old owner's signature stops counting: no credit sells until the new
--     owner signs, at the same version; the old signature is kept, ended;
--   · an owner who gets the seat back finds everything as they left it;
--   · only the owner of this moment confirms, signs, or has an account promoted;
--   · the switches, the credit line and the guests' credit never move;
--   · a replaced account is archived with its reason, and stays the place's.

begin;

create extension if not exists pgtap with schema public;

select plan(30);

insert into auth.users (id) values
  ('00000000-0000-4000-8000-0000000a7108'), ('00000000-0000-4000-8000-0000000b7108'), ('00000000-0000-4000-8000-0000000c7108');
insert into public.consumers (id, first_name) values
  ('00000000-0000-4000-8000-0000000a7108', 'Ana'), ('00000000-0000-4000-8000-0000000b7108', 'Beto'),
  ('00000000-0000-4000-8000-0000000c7108', 'Guest') on conflict do nothing;
insert into public.places (id, slug, status, content_status, currency, name) values
  ('00000000-0000-4000-8000-000000007108', 'mesita-7108-commerce', 'active', 'generating', 'MXN', 'Commerce Probe');
insert into public.place_members (place_id, consumer_id, role, method) values
  ('00000000-0000-4000-8000-000000007108', '00000000-0000-4000-8000-0000000a7108', 'owner', 'review');
insert into public.place_payment_accounts (place_id, stripe_account_id, livemode, charges_enabled) values
  ('00000000-0000-4000-8000-000000007108', 'acct_test_7108a', false, true);
insert into public.place_credit_lines (place_id, livemode, request_id, usd_cents, currency, fx_rate, fx_date,
                                       fx_source, local_cents, fee_min_bps, fee_max_bps, fee_bps,
                                       terms_version, text_sha256, status, signed_at, decided_at)
values ('00000000-0000-4000-8000-000000007108', false, gen_random_uuid(), 100000, 'mxn', 18, current_date,
        'ecb', 1000000, 200, 1000, 500,
        'credit-2026-12', (select sha256 from public.credit_terms where version = 'credit-2026-12'),
        'approved', now() - interval '2 days', now() - interval '2 days');
select public.loyalty_cards_contract_resign('00000000-0000-4000-8000-000000007108', 'mxn',
  '00000000-0000-4000-8000-0000000a7108', 'ana@example.com', 'owner',
  (select version from public.credit_account_terms order by seq desc limit 1),
    (select sha256 from public.credit_account_terms order by seq desc limit 1), null, null);
update public.place_settings set voucher_200 = true, voucher_5000 = true where place_id = '00000000-0000-4000-8000-000000007108';
-- MX$220 of credit a guest holds through every handover below.
insert into public.wallet_purchases (id, consumer_id, place_id, amount_cents, currency, status, stripe_account_id,
                                     voucher, bonus_cents, application_fee_cents, stripe_checkout_session_id)
values ('00000000-0000-4000-8000-0000000d7108', '00000000-0000-4000-8000-0000000c7108', '00000000-0000-4000-8000-000000007108',
        20000, 'mxn', 'open', 'acct_test_7108a', 'voucher_200', 2000, 0, 'cs_test_7108');
select public.wallet_credit_purchase('00000000-0000-4000-8000-0000000d7108', 'pi_test_7108', now(), now());

-- current account | can charge | Stripe's word | confirmed
create function pg_temp.account() returns text language sql as $$
  select concat_ws('|', stripe_account_id, charges_enabled, stripe_charges_enabled, owner_confirmed)
    from public.place_payment_accounts where place_id = '00000000-0000-4000-8000-000000007108'; $$;
create function pg_temp.room() returns bigint language sql as $$
  select limit_cents from public.place_credit_room_batch(array['00000000-0000-4000-8000-000000007108'::uuid], false); $$;
create function pg_temp.buy() returns text language sql as $$
  select coalesce(r ->> 'code', r ->> 'ok') from (select public.wallet_open_purchase(jsonb_build_object(
    'consumer_id', '00000000-0000-4000-8000-0000000c7108', 'place_id', '00000000-0000-4000-8000-000000007108',
    'amount_cents', 20000, 'bonus_cents', 2000, 'currency', 'mxn', 'livemode', false, 'request_id', gen_random_uuid(),
    'stripe_account_id', 'acct_test_7108a', 'voucher', 'voucher_200', 'application_fee_cents', 0), '[]'::jsonb, null) r) x; $$;
create function pg_temp.hand_to(p_new uuid) returns void language plpgsql as $$
begin
  update public.place_members set revoked_at = now()
   where place_id = '00000000-0000-4000-8000-000000007108' and role = 'owner' and revoked_at is null;
  insert into public.place_members (place_id, consumer_id, role, method) values ('00000000-0000-4000-8000-000000007108', p_new, 'owner', 'review');
end $$;
create function pg_temp.sign(p_by uuid) returns uuid language sql as $$
  select public.loyalty_cards_contract_resign('00000000-0000-4000-8000-000000007108', 'mxn', p_by, 'x@example.com', 'owner',
    (select version from public.credit_account_terms order by seq desc limit 1),
    (select sha256 from public.credit_account_terms order by seq desc limit 1), null, null); $$;

-- ── Before ─────────────────────────────────────────────────────────────────
select is(pg_temp.account(), 'acct_test_7108a|t|t|t', 'the owner who connected it charges');
select is(pg_temp.room(), 1000000::bigint, 'and has the whole line');

-- ── The handover ───────────────────────────────────────────────────────────
select pg_temp.hand_to('00000000-0000-4000-8000-0000000b7108');
select is(pg_temp.account(), 'acct_test_7108a|f|t|f', 'a new owner: the account no longer charges, and Stripe''s word is kept');
select is(pg_temp.room(), 0::bigint, 'no credit to sell');
select is(pg_temp.buy(), 'place_cap', 'the purchase lock refuses a voucher');
update public.place_payment_accounts set charges_enabled = true, payouts_enabled = true where stripe_account_id = 'acct_test_7108a';
select is(pg_temp.account(), 'acct_test_7108a|f|t|f', 'Stripe reporting again resumes nothing');
select is((select concat_ws('|', voucher_200, voucher_5000) from public.place_settings where place_id = '00000000-0000-4000-8000-000000007108'),
  't|t', 'the switches stay as they were');
select is((select available_cents + pending_cents from public.wallet_balance('00000000-0000-4000-8000-0000000c7108', '00000000-0000-4000-8000-000000007108', 'mxn', false))::bigint,
  22000::bigint, 'the guest keeps the credit');
select is((public.place_credit_limit_info('00000000-0000-4000-8000-000000007108', false) ->> 'limit_cents')::bigint, 1000000::bigint,
  'the line itself is untouched');

-- ── The old owner, back ────────────────────────────────────────────────────
select pg_temp.hand_to('00000000-0000-4000-8000-0000000a7108');
select is(pg_temp.account(), 'acct_test_7108a|t|t|t', 'the same owner back: it charges again');
select is(pg_temp.room(), 1000000::bigint, 'and their signature counts again');
select pg_temp.hand_to('00000000-0000-4000-8000-0000000b7108');

-- ── Only the owner of this moment ──────────────────────────────────────────
select is(public.place_payment_account_confirm('00000000-0000-4000-8000-000000007108', '00000000-0000-4000-8000-0000000a7108', false) ->> 'code',
  'owner_only', 'the former owner confirms nothing');
select throws_like($$ select pg_temp.sign('00000000-0000-4000-8000-0000000a7108') $$, '%not_the_owner%', 'nor signs');
select is(pg_temp.account(), 'acct_test_7108a|f|t|f', 'and nothing moved');

-- ── Confirming, then signing ───────────────────────────────────────────────
select is(public.place_payment_account_confirm('00000000-0000-4000-8000-000000007108', '00000000-0000-4000-8000-0000000b7108', false) ->> 'ok',
  'true', 'the new owner keeps the account');
select is(pg_temp.account(), 'acct_test_7108a|t|t|t', 'it charges at once, with no word from Stripe');
select is(pg_temp.room(), 0::bigint, 'credit still waits for the signature');
select lives_ok($$ select pg_temp.sign('00000000-0000-4000-8000-0000000b7108') $$, 'the new owner signs the same version');
select is(pg_temp.room(), 1000000::bigint, 'and the line sells again');
select is((select string_agg((ended_at is null)::text || '|' || coalesce(split_part(end_reason, ':', 1), '-') || '|' || signed_by, ',' order by ended_at nulls last)
             from public.loyalty_cards_contracts where place_id = '00000000-0000-4000-8000-000000007108'),
  'false|new_owner|00000000-0000-4000-8000-0000000a7108,true|-|00000000-0000-4000-8000-0000000b7108', 'the old signature is kept, ended');
select is((select concat_ws('|', voucher_200, voucher_5000) from public.place_settings where place_id = '00000000-0000-4000-8000-000000007108'),
  't|t', 'signing again turned no switch off');

-- ── Another account ────────────────────────────────────────────────────────
insert into public.place_payment_accounts_other (stripe_account_id, place_id, livemode, status, owner_id, connected_by)
values ('acct_test_7108b', '00000000-0000-4000-8000-000000007108', false, 'pending', '00000000-0000-4000-8000-0000000b7108', '00000000-0000-4000-8000-0000000b7108');
select throws_ok($$ insert into public.place_payment_accounts_other (stripe_account_id, place_id, livemode, status)
  values ('acct_test_7108c', '00000000-0000-4000-8000-000000007108', false, 'pending') $$, '23505', null, 'one account being set up at a time');
select is(public.place_payment_account_promote('acct_test_7108b', '{"charges_enabled": false}'::jsonb) ->> 'code', 'not_ready',
  'an account that cannot charge replaces nothing');
select is(pg_temp.account(), 'acct_test_7108a|t|t|t', 'so the current one keeps selling');
select is(public.place_payment_account_promote('acct_test_7108b', '{"charges_enabled": true, "requirements_due": []}'::jsonb) ->> 'ok', 'true', 'ready: it becomes the current one');
select is(pg_temp.account(), 'acct_test_7108b|t|t|t', 'and charges');
select is((select concat_ws('|', stripe_account_id, status, archive_reason) from public.place_payment_accounts_other where place_id = '00000000-0000-4000-8000-000000007108'),
  'acct_test_7108a|archived|replaced', 'the old one is archived');

insert into public.place_payment_accounts_other (stripe_account_id, place_id, livemode, status, owner_id)
values ('acct_test_7108d', '00000000-0000-4000-8000-000000007108', false, 'pending', '00000000-0000-4000-8000-0000000b7108');
select pg_temp.hand_to('00000000-0000-4000-8000-0000000a7108');
select is(public.place_payment_account_promote('acct_test_7108d', '{"charges_enabled": true}'::jsonb) ->> 'code', 'owner_changed',
  'an account a former owner started never takes the place''s money');

-- ── Who can read it ────────────────────────────────────────────────────────
select ok(not has_table_privilege('anon', 'public.place_payment_accounts_other', 'SELECT')
  and not has_table_privilege('authenticated', 'public.place_payment_accounts_other', 'SELECT')
  and (select relrowsecurity from pg_class where oid = 'public.place_payment_accounts_other'::regclass), 'the accounts are Edge Functions'' only');
select ok(not has_function_privilege('authenticated', 'public.place_payment_account_confirm(uuid, uuid, boolean)', 'EXECUTE')
  and not has_function_privilege('authenticated', 'public.place_payment_account_promote(text, jsonb)', 'EXECUTE'), 'and so are the two doors');

select * from finish();
rollback;
