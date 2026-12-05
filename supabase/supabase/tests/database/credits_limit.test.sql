-- MESITA-5409 — Credit lines: a place's Credits Limit is the sum of its
-- approved, not-ended credit lines in a livemode and its currency; lines fill
-- oldest first; one pending request per place and mode; approve · reject ·
-- end under the row lock; Mesita's fee clamped to the newest signed line's
-- range; a grant never moves the fee. (Replaces the MESITA-3947/4732 tiers
-- and the per-place override.)

begin;

create extension if not exists pgtap with schema public;

select plan(47);

insert into auth.users (id) values ('00000000-0000-4000-8000-0000000a5409');
insert into public.consumers (id) values ('00000000-0000-4000-8000-0000000a5409');
insert into public.places (id, slug, status, content_status, currency, name) values
  ('00000000-0000-4000-8000-000000015409', 'mesita-5409-lines', 'active', 'generating', 'MXN', 'Lines Probe'),
  ('00000000-0000-4000-8000-000000025409', 'mesita-5409-fee', 'active', 'generating', 'MXN', 'Lines Probe Fee'),
  ('00000000-0000-4000-8000-000000035409', 'mesita-5409-lock', 'active', 'generating', 'MXN', 'Lines Probe Lock');
update public.place_google set google_name = 'Lines Probe' where place_id = '00000000-0000-4000-8000-000000015409';
update public.place_google set google_name = 'Lines Probe Fee' where place_id = '00000000-0000-4000-8000-000000025409';
update public.place_google set google_name = 'Lines Probe Lock' where place_id = '00000000-0000-4000-8000-000000035409';

-- A signed (ECB) line as the request EF writes it.
create or replace function pg_temp.request(p_place uuid, p_livemode boolean, p_usd bigint, p_local bigint,
                                           p_signed_at timestamptz,
                                           p_min int default 200, p_max int default 1000, p_fee int default 500,
                                           p_currency text default 'MXN')
returns uuid language sql as $$
  insert into public.place_credit_lines (place_id, livemode, request_id, usd_cents, currency, fx_rate, fx_date,
                                         fx_source, local_cents, fee_min_bps, fee_max_bps, fee_bps,
                                         terms_version, text_sha256, status, signed_at)
  values (p_place, p_livemode, gen_random_uuid(), p_usd, p_currency,
          case when p_currency = 'USD' then 1 else 18 end, current_date,
          case when p_currency = 'USD' then 'identity' else 'ecb' end, p_local, p_min, p_max, p_fee,
          'credit-2026-12', (select sha256 from public.credit_terms where version = 'credit-2026-12'),
          'pending', p_signed_at)
  returning id
$$;

create or replace function pg_temp.decide(p_line uuid, p_action text, p_note text default null)
returns jsonb language sql as $$
  select public.admin_decide_credit_line(p_line, p_action, p_note, '00000000-0000-4000-8000-0000000a5409')
$$;

-- Money in flight counts as outstanding (wallet_place_outstanding).
create or replace function pg_temp.owe(p_place uuid, p_cents int, p_livemode boolean default false)
returns void language sql as $$
  insert into public.wallet_purchases (consumer_id, place_id, amount_cents, currency, status, livemode,
                                       stripe_account_id, voucher, bonus_cents, application_fee_cents)
  values ('00000000-0000-4000-8000-0000000a5409', p_place, p_cents, 'mxn', 'opening', p_livemode,
          'acct_test_5409', 'voucher_1000', 0, 0)
$$;

-- ━━━ EF-only ━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━

select ok(
  not has_table_privilege('anon', 'public.place_credit_lines', 'SELECT')
    and not has_table_privilege('authenticated', 'public.place_credit_lines', 'SELECT')
    and not has_table_privilege('anon', 'public.fx_daily_rates', 'SELECT')
    and not has_table_privilege('authenticated', 'public.fx_daily_rates', 'SELECT')
    and not has_table_privilege('anon', 'public.credit_terms', 'SELECT')
    and not has_table_privilege('authenticated', 'public.credit_terms', 'SELECT'),
  'place_credit_lines, fx_daily_rates and credit_terms are EF-only');

select ok(
  (select bool_and(relrowsecurity) from pg_class
    where oid in ('public.place_credit_lines'::regclass, 'public.fx_daily_rates'::regclass, 'public.credit_terms'::regclass)),
  'RLS is on for all three');

select ok(
  not has_function_privilege('authenticated', 'public.place_credit_limit_info(uuid, boolean)', 'EXECUTE')
    and not has_function_privilege('authenticated', 'public.place_credit_limit(uuid, boolean)', 'EXECUTE')
    and not has_function_privilege('authenticated', 'public.place_credit_line_chain(uuid, boolean)', 'EXECUTE')
    and not has_function_privilege('authenticated', 'public.admin_decide_credit_line(uuid, text, text, uuid)', 'EXECUTE')
    and not has_function_privilege('authenticated', 'public.admin_grant_credit_line(uuid, boolean, bigint, text, uuid, text)', 'EXECUTE')
    and not has_function_privilege('authenticated', 'public.admin_credit_lines(boolean)', 'EXECUTE')
    and not has_function_privilege('anon', 'public.admin_decide_credit_line(uuid, text, text, uuid)', 'EXECUTE'),
  'the limit, chain, decide, grant and list functions are service-role only');

select ok(
  exists (select 1 from public.admin_reset_preserve where table_name = 'credit_terms')
    and exists (select 1 from public.admin_reset_preserve where table_name = 'fx_daily_rates'),
  'a database reset keeps the terms and the rates');

-- ━━━ Terms and fee range ━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━

select is(
  (select count(*)::int from public.credit_terms
    where version in ('credit-2026-12', 'legacy-2026-12') and sha256 = encode(sha256(convert_to(text, 'UTF8')), 'hex')),
  2, 'both terms versions are seeded and their sha256 is the text''s');

select is(
  (select array[voucher_fee_min_bps, voucher_fee_bps, voucher_fee_max_bps] from public.cashback_defaults),
  array[200, 500, 1000], 'Mesita''s fee: 2 %–10 %, 5 % today');

select throws_ok(
  $$update public.cashback_defaults set voucher_fee_bps = 1100$$,
  '23514', null, 'the fee today cannot leave the range');

select throws_ok(
  $$update public.cashback_defaults set voucher_fee_max_bps = 2100$$,
  '23514', null, 'the range tops out at 20 %');

-- ━━━ No line: no limit ━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━

select is(
  public.place_credit_limit_info('00000000-0000-4000-8000-000000015409', false),
  jsonb_build_object('limit_cents', 0, 'currency', 'MXN', 'tier', 'credit_lines', 'next', null,
                     'fee_bps', 500, 'fee_line_id', null),
  'a place with no line: limit 0, fee = the Admin fee');

select ok(
  public.place_credit_limit_info('00000000-0000-4000-8000-0000000f5409', false) is null
    and public.place_credit_limit('00000000-0000-4000-8000-0000000f5409', false) is null,
  'no such place: no limit (the buy refuses)');

-- ━━━ The catalog and one pending ━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━

select throws_ok(
  $$select pg_temp.request('00000000-0000-4000-8000-000000015409', false, 500000, 9000000, now())$$,
  '23514', null, 'only US$1,000 · 10,000 · 100,000 are lines');

create temp table l1 as select pg_temp.request('00000000-0000-4000-8000-000000015409', false, 100000, 1000000, now() - interval '2 days') as id;

select throws_ok(
  $$select pg_temp.request('00000000-0000-4000-8000-000000015409', false, 1000000, 18000000, now())$$,
  '23505', null, 'one pending request per place per mode');

select lives_ok(
  $$select pg_temp.request('00000000-0000-4000-8000-000000015409', true, 1000000, 18000000, now())$$,
  'the other mode has its own pending slot');

-- ━━━ Approve · reject · end ━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━

select is(pg_temp.decide((select id from l1), 'approve') ->> 'code', 'stripe_not_charging',
  'approve re-checks that Stripe charges in the line''s mode');
select is((select status from public.place_credit_lines where id = (select id from l1)), 'pending',
  'a refused approve leaves the line pending');

insert into public.place_payment_accounts (place_id, stripe_account_id, livemode, charges_enabled)
values ('00000000-0000-4000-8000-000000015409', 'acct_test_5409', false, true);

select is(pg_temp.decide((select id from l1), 'approve') - 'line_id' - 'place_id',
  jsonb_build_object('ok', true, 'limit_before_cents', 0, 'limit_after_cents', 1000000),
  'approve is live at once');
select is(pg_temp.decide((select id from l1), 'approve') ->> 'code', 'not_pending', 'approve only from pending');
select is(pg_temp.decide((select id from l1), 'reject') ->> 'code', 'not_pending', 'reject only from pending');

create temp table l2 as select pg_temp.request('00000000-0000-4000-8000-000000015409', false, 1000000, 1800000, now() - interval '1 day') as id;
select is(pg_temp.decide((select id from l2), 'approve') ->> 'limit_after_cents', '2800000', 'limit = Σ approved lines');

create temp table l3 as select pg_temp.request('00000000-0000-4000-8000-000000015409', false, 100000, 1800000, now()) as id;
select is(pg_temp.decide((select id from l3), 'reject') ->> 'code', 'note_required', 'reject needs a note (MESITA-5550)');
select is(pg_temp.decide((select id from l3), 'reject', '   ') ->> 'code', 'note_required', 'a blank note is no note');
select is(
  (select array[status, decided_at::text, decided_by::text, decision_note] from public.place_credit_lines where id = (select id from l3)),
  array['pending', null, null, null], 'a refused reject writes nothing: the line stays pending');
select is(pg_temp.decide((select id from l3), 'reject', 'Too soon') ->> 'ok', 'true', 'reject from pending');
select is(
  (select array[status, decision_note] from public.place_credit_lines where id = (select id from l3)),
  array['rejected', 'Too soon'], 'a rejected line keeps the note the place reads');
select is(public.place_credit_limit('00000000-0000-4000-8000-000000015409', false), 2800000::bigint,
  'a rejected line never counts');

-- A pending line in a currency the place no longer has.
create temp table lusd as select pg_temp.request('00000000-0000-4000-8000-000000015409', false, 100000, 100000, now(),
                                                   p_currency => 'USD') as id;
select is(pg_temp.decide((select id from lusd), 'approve') ->> 'code', 'currency_mismatch',
  'approve re-checks the place''s currency');
update public.place_credit_lines set status = 'withdrawn', decided_at = now() where id = (select id from lusd);

-- ━━━ The chain: oldest first ━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━

select is(
  (select array_agg(used_cents order by seq) from public.place_credit_line_chain('00000000-0000-4000-8000-000000015409', false)),
  array[0, 0]::bigint[], 'nothing owed: both lines empty');

select pg_temp.owe('00000000-0000-4000-8000-000000015409', 1000000);
select is(
  (select array_agg(used_cents order by seq) from public.place_credit_line_chain('00000000-0000-4000-8000-000000015409', false)),
  array[1000000, 0]::bigint[], 'exactly line 1''s amount: line 1 full, line 2 untouched');

select pg_temp.owe('00000000-0000-4000-8000-000000015409', 500000);
select is(
  (select array_agg(array[used_cents, remaining_cents] order by seq) from public.place_credit_line_chain('00000000-0000-4000-8000-000000015409', false)),
  array[array[1000000, 0], array[500000, 1300000]]::bigint[], 'Docs example: 10k and 18k, 15k owed → line 1 full, line 2 used 5k');

-- ━━━ The buy reads the limit itself ━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━

select is(
  public.wallet_open_purchase(
    jsonb_build_object('consumer_id', '00000000-0000-4000-8000-0000000a5409', 'place_id', '00000000-0000-4000-8000-000000015409',
      'amount_cents', 1000000, 'currency', 'mxn', 'livemode', false, 'stripe_account_id', 'acct_test_5409',
      'voucher', 'voucher_5000', 'bonus_cents', 500000, 'application_fee_cents', 50000,
      'request_id', '00000000-0000-4000-8000-0000000b5409', 'pay_source', 'card'),
    '[]'::jsonb, 999999999) ->> 'code',
  'place_cap', 'a high hint cannot lift the limit: the buy reads the lines inside the lock');

-- ━━━ Livemode apart ━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━

select is(public.place_credit_limit('00000000-0000-4000-8000-000000015409', true), 0::bigint,
  'test-mode lines never count toward the live limit');
select is(
  public.admin_grant_credit_line('00000000-0000-4000-8000-000000015409', true, 700000, 'Pilot', '00000000-0000-4000-8000-0000000a5409', null) ->> 'limit_after_cents',
  '700000', 'a live line counts live');
select is(public.place_credit_limit('00000000-0000-4000-8000-000000015409', false), 2800000::bigint,
  'and never toward the test-mode limit');
select is(public.place_credit_limit('00000000-0000-4000-8000-000000015409'), 2800000::bigint,
  'the one-argument bridge is the larger universe');

-- ━━━ End ━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━

select is(pg_temp.decide((select id from l2), 'end') ->> 'code', 'note_required', 'end needs a note');
select is(pg_temp.decide((select id from l2), 'end', 'Disputes') - 'line_id' - 'place_id',
  jsonb_build_object('ok', true, 'limit_before_cents', 2800000, 'limit_after_cents', 1000000),
  'end drops the limit at once');
select is(pg_temp.decide((select id from l2), 'end', 'Again') ->> 'code', 'not_approved', 'an ended line stays ended');
select throws_ok(
  $$update public.place_credit_lines set local_cents = 1 where id = (select id from l1)$$,
  '23514', null, 'a line''s signed terms never change');

-- ━━━ One fee per place ━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━

-- A carried-over (legacy) line only: pinned at 5 %.
insert into public.place_credit_lines (place_id, livemode, request_id, currency, fx_source, local_cents,
                                       fee_min_bps, fee_max_bps, fee_bps, terms_version, text_sha256, status, decided_at, signed_at)
values ('00000000-0000-4000-8000-000000025409', false, gen_random_uuid(), 'MXN', 'legacy', 1000000, 500, 500, 500,
        'legacy-2026-12', (select sha256 from public.credit_terms where version = 'legacy-2026-12'), 'approved', now(), now() - interval '3 days');
update public.cashback_defaults set voucher_fee_max_bps = 1500, voucher_fee_bps = 1200;
select is((public.place_credit_limit_info('00000000-0000-4000-8000-000000025409', false) ->> 'fee_bps')::int, 500,
  'with only a legacy line the fee stays 5 %');

insert into public.place_payment_accounts (place_id, stripe_account_id, livemode, charges_enabled)
values ('00000000-0000-4000-8000-000000025409', 'acct_test_5409b', false, true);
create temp table f1 as select pg_temp.request('00000000-0000-4000-8000-000000025409', false, 100000, 1800000, now() - interval '1 day') as id;
select pg_temp.decide((select id from f1), 'approve');
select is((public.place_credit_limit_info('00000000-0000-4000-8000-000000025409', false) ->> 'fee_bps')::int, 1000,
  'the Admin fee clamps to the newest signed line''s range (12 % → 10 %)');
update public.cashback_defaults set voucher_fee_min_bps = 100, voucher_fee_bps = 100;
select is((public.place_credit_limit_info('00000000-0000-4000-8000-000000025409', false) ->> 'fee_bps')::int, 200,
  'and from below (1 % → 2 %)');

select is(
  (public.admin_grant_credit_line('00000000-0000-4000-8000-000000025409', false, 5000000, 'Trusted', '00000000-0000-4000-8000-0000000a5409', null) ->> 'ok'),
  'true', 'Grant credit line writes an approved manual line');
select is(
  public.place_credit_limit_info('00000000-0000-4000-8000-000000025409', false) - 'limit_cents' - 'currency' - 'tier' - 'next',
  jsonb_build_object('fee_bps', 200, 'fee_line_id', (select id from f1)),
  'a grant never moves the fee');
select is(public.admin_grant_credit_line('00000000-0000-4000-8000-000000025409', false, 100, ' ', '00000000-0000-4000-8000-0000000a5409', null) ->> 'code',
  'note_required', 'a grant needs a note');

update public.place_credit_lines set ended_at = now(), end_note = 'x' where place_id = '00000000-0000-4000-8000-000000025409';
select is((public.place_credit_limit_info('00000000-0000-4000-8000-000000025409', false) ->> 'fee_bps')::int, 100,
  'every line ended: limit 0 and the Admin fee');

-- ━━━ The currency locks once a line is approved ━━━━━━━━━━━━━━━━━━━━━━━━━━━━

select ok(public.place_currency_open('00000000-0000-4000-8000-000000035409'), 'no money, no line: the currency is open');
select public.admin_grant_credit_line('00000000-0000-4000-8000-000000035409', false, 100000, 'Lock probe', '00000000-0000-4000-8000-0000000a5409', null);
select ok(not public.place_currency_open('00000000-0000-4000-8000-000000035409'), 'an approved line locks it');

select * from finish();
rollback;
