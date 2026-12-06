-- MESITA-5134 — one package for every place, each offer its own switch.
-- The numbers live once, in cashback_defaults (cashback 5%, Welcome +50%,
-- Small +10%, Medium +15%, Big +50%) under the credits agreement v2's
-- ceilings and the ladder; every reader reads that row for every place; each
-- save is logged; each voucher needs a charging Stripe account and a signed
-- agreement, and Cashback (loyalty_cards) is off in the MVP (MESITA-5145); a re-sign keeps the switches; the
-- Credits Limit counts money in flight under one lock; ranking counts only
-- what a place offers.

begin;

create extension if not exists pgtap with schema public;

select plan(36);

insert into auth.users (id) values ('00000000-0000-4000-8000-0000000f5134'), ('00000000-0000-4000-8000-0000000a5134'),
  ('00000000-0000-4000-8000-0000000d5134');
-- d5134: a second guest, so the limit below is tested apart from MESITA-5848's
-- one open purchase per guest, place and voucher.
insert into public.consumers (id) values ('00000000-0000-4000-8000-0000000a5134'), ('00000000-0000-4000-8000-0000000d5134');

-- ━━━ The seed and the rules ━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━

select is(
  (select (returning_bps, welcome_bonus_bps, small_bonus_bps, medium_bonus_bps, big_bonus_bps)::text from public.cashback_defaults where id),
  '(500,5000,1000,1500,5000)', 'the package: cashback 5%, Welcome +50%, Small +10%, Medium +15%, Big +50%');
select is(
  (select (column_default)::text from information_schema.columns
    where table_schema = 'public' and table_name = 'cashback_defaults' and column_name = 'medium_bonus_bps'),
  '1500', 'a fresh row seeds the package');

select lives_ok(
  $$update public.cashback_defaults set returning_bps = 100, small_bonus_bps = 1000, medium_bonus_bps = 1000, big_bonus_bps = 5000, welcome_bonus_bps = 5000 where id$$,
  'values inside the ceilings and the ladder save');
select throws_ok($$update public.cashback_defaults set returning_bps = 0 where id$$, '23514', null, 'cashback below 1% is refused (0% would print "0% back")');
select throws_ok($$update public.cashback_defaults set returning_bps = 1100, small_bonus_bps = 2000 where id$$, '23514', null, 'cashback above 10% is refused');
select throws_ok($$update public.cashback_defaults set big_bonus_bps = 5100 where id$$, '23514', null, 'a bonus above +50% is refused');
select throws_ok($$update public.cashback_defaults set returning_bps = 1000 where id$$, '23514', null, 'cashback at Small''s bonus is refused: Prepay always beats Pay');
select throws_ok($$update public.cashback_defaults set welcome_bonus_bps = 500 where id$$, '23514', null, 'Welcome below Small is refused');
select throws_ok($$update public.cashback_defaults set medium_bonus_bps = 900 where id$$, '23514', null, 'Medium below Small is refused');
select throws_ok($$update public.cashback_defaults set big_bonus_bps = 900 where id$$, '23514', null, 'Big below Medium is refused');

-- ━━━ History ━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━

update public.cashback_defaults set returning_bps = 500, updated_by = 'pato@probe' where id;
select is(
  (select (old_row ->> 'returning_bps') || '>' || (new_row ->> 'returning_bps') || ':' || changed_by
     from public.cashback_defaults_history order by id desc limit 1),
  '100>500:pato@probe', 'a save writes the old row, the new row and who, in its own statement');
select ok(
  (select relrowsecurity from pg_class where oid = 'public.cashback_defaults_history'::regclass)
  and not exists (select 1 from pg_policies where schemaname = 'public' and tablename = 'cashback_defaults_history')
  and not has_table_privilege('anon', 'public.cashback_defaults_history', 'SELECT')
  and not has_table_privilege('authenticated', 'public.cashback_defaults_history', 'SELECT')
  and not has_table_privilege('authenticated', 'public.cashback_defaults_history', 'INSERT'),
  'the history is EF-only: RLS on, no policy, no client grant');
select ok(exists (select 1 from public.admin_reset_preserve where table_name = 'cashback_defaults_history'),
  'a database reset keeps the history');

-- ━━━ Every reader reads the package ━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━

insert into public.places (id, slug, status, content_status, currency, name) values
  ('00000000-0000-4000-8000-000000015134', 'mesita-5134-on', 'active', 'ready', 'MXN', 'Package On'),
  ('00000000-0000-4000-8000-000000025134', 'mesita-5134-off', 'active', 'ready', 'MXN', 'Package Off');
update public.places set family_keys = array['tacos'], lat = 25.700, lng = -100.30, business_status = 'OPERATIONAL' where id = '00000000-0000-4000-8000-000000015134';
update public.place_google set google_name = 'Package On', google_stars_overall = 4.5, google_review_count = 100 where place_id = '00000000-0000-4000-8000-000000015134';
update public.place_enrichment set enrichment_sources = '{}'::jsonb where place_id = '00000000-0000-4000-8000-000000015134';
update public.places set family_keys = array['tacos'], lat = 25.670, lng = -100.30, business_status = 'OPERATIONAL' where id = '00000000-0000-4000-8000-000000025134';
update public.place_google set google_name = 'Package Off', google_stars_overall = 4.5, google_review_count = 100 where place_id = '00000000-0000-4000-8000-000000025134';
update public.place_enrichment set enrichment_sources = '{}'::jsonb where place_id = '00000000-0000-4000-8000-000000025134';
update public.places set content_status = 'generating' where id::text not like '00000000-0000-4000-8000-0000000_5134';
-- A parked place row that says 10%: never read.
insert into public.place_cashback_settings (place_id, returning_bps, small_bonus_bps)
values ('00000000-0000-4000-8000-000000015134', 1000, 2000);

select is((select returning_bps from public.place_cashback_rates('00000000-0000-4000-8000-000000015134')), 500,
  'a place with its own parked row reads the package');
select is((select returning_bps from public.place_cashback_rates('00000000-0000-4000-8000-0000000e5134')), 500,
  'any place reads the package');
select is(
  (select count(*)::int from pg_proc p join pg_namespace n on n.oid = p.pronamespace
    where n.nspname = 'public' and p.prosrc ~ 'place_cashback_settings'),
  0, 'no SQL function reads the parked place columns');

-- ━━━ Each offer needs Stripe and the agreement ━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━

-- The signer is a foreign key to auth.users (MESITA-6196).
insert into auth.users (id) values ('00000000-0000-4000-8000-0000000f5134') on conflict (id) do nothing;
insert into public.loyalty_cards_contracts (place_id, signed_by, signer_role, terms_version, text_sha256)
values ('00000000-0000-4000-8000-000000015134', '00000000-0000-4000-8000-0000000f5134', 'owner', 'draft-2026-11', repeat('0', 64));
-- (the place_settings row exists from the place's birth, MESITA-5494)
select throws_like(
  $$update public.place_settings set loyalty_cards = true where place_id = '00000000-0000-4000-8000-000000015134'$$,
  'cashback_off:%', 'Cashback is refused with cashback_off: first, before the Stripe and agreement checks (MESITA-5145)');
select throws_like(
  $$update public.place_settings set voucher_1000 = true, prepayments = true where place_id = '00000000-0000-4000-8000-000000015134'$$,
  'needs_stripe:%', 'a voucher without a charging Stripe account is refused the same way');

insert into public.place_payment_accounts (place_id, stripe_account_id, livemode, charges_enabled)
values ('00000000-0000-4000-8000-000000015134', 'acct_test_5134', true, true);
select lives_ok(
  $$update public.place_settings set voucher_1000 = true, prepayments = true
     where place_id = '00000000-0000-4000-8000-000000015134'$$,
  'an account charging in either mode lets a voucher on (the door asks for the server''s mode)');
select lives_ok(
  $$update public.place_settings set loyalty_cards = false where place_id = '00000000-0000-4000-8000-000000015134'$$,
  'each offer is its own switch: writing Cashback off is allowed and leaves the voucher on');
select is((select voucher_1000 from public.place_settings where place_id = '00000000-0000-4000-8000-000000015134'), true,
  'the voucher is still on');

insert into public.place_payment_accounts (place_id, stripe_account_id, livemode, charges_enabled)
values ('00000000-0000-4000-8000-000000025134', 'acct_test_25134', false, true);
-- (the place_settings row exists from the place's birth, MESITA-5494)
select throws_like(
  $$update public.place_settings set voucher_200 = true, prepayments = true where place_id = '00000000-0000-4000-8000-000000025134'$$,
  'loyalty_cards_unsigned%', 'a voucher without a signed agreement is refused');

-- ━━━ The re-sign keeps the switches ━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━

select ok(
  public.loyalty_cards_contract_resign('00000000-0000-4000-8000-000000015134', 'MXN', '00000000-0000-4000-8000-0000000f5134',
    null, 'owner', 'package-2026-11', repeat('1', 64), null, null) is not null,
  'a v1 place re-signs at v2 in one call');
select is(
  (select string_agg(terms_version || ':' || (ended_at is null)::text, ',' order by signed_at, terms_version)
     from public.loyalty_cards_contracts where place_id = '00000000-0000-4000-8000-000000015134'),
  'draft-2026-11:false,package-2026-11:true', 'the old row ends, the new one is the live one');
select is(
  (select (loyalty_cards, prepayments, voucher_1000)::text from public.place_settings where place_id = '00000000-0000-4000-8000-000000015134'),
  '(f,t,t)', 're-signing keeps the place''s offers on (Cashback stays off, MESITA-5145)');
select ok(
  not has_function_privilege('authenticated', 'public.loyalty_cards_contract_resign(uuid, text, uuid, text, text, text, text, text, text)', 'EXECUTE')
  and not has_function_privilege('authenticated', 'public.wallet_open_purchase(jsonb, jsonb, bigint)', 'EXECUTE')
  and not has_function_privilege('anon', 'public.wallet_open_purchase(jsonb, jsonb, bigint)', 'EXECUTE'),
  'the re-sign and the locked buy are service-role only');

-- ━━━ Ranking counts only what a place offers ━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━

create or replace function pg_temp.order_with(p_exp double precision)
returns text language sql as $$
  select string_agg(case e #>> '{}' when '00000000-0000-4000-8000-000000015134' then 'on' else 'off' end, ',' order by o)
    from jsonb_array_elements(public.catalog_rank_lanes(
    p_lat => 25.670, p_lng => -100.30, p_families => null, p_known_families => array['tacos'], p_require_active => false,
    p_config => jsonb_build_object(
      'organic', jsonb_build_object('halfKm', 1, 'distanceExp', 2, 'googleExp', 0.5, 'premierExp', 0, 'offersExp', p_exp),
      'ad', jsonb_build_object('halfKm', 1, 'distanceExp', 2, 'googleExp', 0.5, 'premierExp', 1, 'offersExp', p_exp),
      'premier1', 2,
      'premier2', 5)) -> 'ids') with ordinality as t(e, o)
$$;
select is(pg_temp.order_with(0), 'off,on', 'without the offers factor the nearer place leads');
select is(pg_temp.order_with(1), 'on,off', 'with it, the place that offers something leads; one that offers nothing scores 0');

-- ━━━ The Credits Limit counts money in flight, under one lock ━━━━━━━━━━━━━━

-- MESITA-5409: the buy reads its limit from the place's credit lines.
insert into public.place_credit_lines (place_id, livemode, request_id, currency, fx_source, local_cents,
                                       fee_min_bps, fee_max_bps, fee_bps, terms_version, text_sha256, status, decided_at)
values ('00000000-0000-4000-8000-000000015134', false, gen_random_uuid(), 'MXN', 'manual', 5000000, 500, 500, 500,
        'legacy-2026-12', (select sha256 from public.credit_terms where version = 'legacy-2026-12'), 'approved', now());

select is(
  public.wallet_open_purchase(
    jsonb_build_object('consumer_id', '00000000-0000-4000-8000-0000000a5134', 'place_id', '00000000-0000-4000-8000-000000015134',
      'amount_cents', 1000000, 'currency', 'mxn', 'livemode', false, 'stripe_account_id', 'acct_test_5134',
      'voucher', 'voucher_5000', 'bonus_cents', 500000, 'application_fee_cents', 50000,
      'request_id', '00000000-0000-4000-8000-0000000b5134', 'pay_source', 'card'),
    '[]'::jsonb, 5000000) ->> 'ok',
  'true', 'a Big opens under the limit');
select is(public.wallet_place_outstanding('00000000-0000-4000-8000-000000015134', 'MXN', false), 1500000,
  'its price and bonus count as owed while it is being paid');
select is(
  public.wallet_open_purchase(
    jsonb_build_object('consumer_id', '00000000-0000-4000-8000-0000000a5134', 'place_id', '00000000-0000-4000-8000-000000015134',
      'amount_cents', 1000000, 'currency', 'mxn', 'livemode', false, 'stripe_account_id', 'acct_test_5134',
      'voucher', 'voucher_5000', 'bonus_cents', 500000, 'application_fee_cents', 50000,
      'request_id', '00000000-0000-4000-8000-0000000b5134', 'pay_source', 'card'),
    '[]'::jsonb, 5000000) ->> 'code',
  'duplicate', 'the same request_id again opens nothing: the caller resumes');
select is(
  public.wallet_open_purchase(
    jsonb_build_object('consumer_id', '00000000-0000-4000-8000-0000000d5134', 'place_id', '00000000-0000-4000-8000-000000015134',
      'amount_cents', 1000000, 'currency', 'mxn', 'livemode', false, 'stripe_account_id', 'acct_test_5134',
      'voucher', 'voucher_5000', 'bonus_cents', 500000, 'application_fee_cents', 50000,
      'request_id', '00000000-0000-4000-8000-0000000c5134', 'pay_source', 'card'),
    '[]'::jsonb, 2000000) ->> 'code',
  'place_cap', 'another guest''s Big that would pass the limit with the first still in flight is refused');
update public.wallet_purchases set created_at = now() - interval '31 minutes'
 where place_id = '00000000-0000-4000-8000-000000015134';
select is(public.wallet_place_outstanding('00000000-0000-4000-8000-000000015134', 'MXN', false), 0,
  'a purchase abandoned over 30 minutes no longer counts (the settle cron closes it)');


-- ━━━ The Prepay preview's order (MESITA-5158) ━━━━━━━━━━━━━━━━━━━━━━━━━━━━━

select is(
  (select preview_order from public.cashback_defaults where id),
  '{voucher_welcome,voucher_1000,voucher_200,voucher_5000}'::text[],
  'the preview order defaults to Welcome, Medium, Small, Big');

select lives_ok(
  $$update public.cashback_defaults set preview_order = '{voucher_5000,voucher_200,voucher_1000,voucher_welcome}' where id$$,
  'any order of the four vouchers saves');

select throws_ok(
  $$update public.cashback_defaults set preview_order = '{voucher_welcome,voucher_welcome,voucher_200,voucher_5000}' where id$$,
  '23514', null,
  'an order that repeats or misses a voucher is refused');

select * from finish();
rollback;
