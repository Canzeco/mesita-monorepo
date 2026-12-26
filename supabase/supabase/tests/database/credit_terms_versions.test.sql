-- MESITA-5637 — The credit line terms say what the system does. The version
-- a request signs today, credit-2026-12-2, says redeemed credit frees the
-- oldest line first (what MESITA-5590 made the ledger do). credit-2026-12,
-- which said newest first, is stored exactly as places signed it; a line
-- signed at it keeps it and keeps counting beside a line signed at the new
-- version.

begin;

create extension if not exists pgtap with schema public;

select plan(11);

-- ━━━ The signed text is never edited ━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━

select is(
  (select encode(sha256(convert_to(text, 'UTF8')), 'hex') from public.credit_terms where version = 'credit-2026-12'),
  '2941f6ee3d65bcf964f104a2301856c3c950cb7e45ed8a0b7ebdff2156a6bc5a',
  'credit-2026-12 is byte for byte the text places signed');

select ok(
  (select text like '%Credit your guests redeem frees your newest line first.%'
     from public.credit_terms where version = 'credit-2026-12'),
  'its clause 4 still reads as signed: newest first');

select throws_ok(
  $$update public.credit_terms set text = replace(text, 'newest', 'oldest') where version = 'credit-2026-12'$$,
  '23514', null, 'a stored text cannot be reworded under its sha256');

-- ━━━ The current version ━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━

select is(
  (select sha256 from public.credit_terms where version = 'credit-2026-12-2'),
  (select encode(sha256(convert_to(text, 'UTF8')), 'hex') from public.credit_terms where version = 'credit-2026-12-2'),
  'credit-2026-12-2 is seeded and its sha256 is the text''s');

select ok(
  (select text like '%4. How lines fill. Your lines fill oldest first. Credit your guests redeem frees your oldest line first. This order applies to every line your place holds, including lines signed under earlier terms. When the credit your guests hold reaches the total of your lines, new sales pause until guests redeem or a new line is approved.%'
          and text not like '%newest%'
     from public.credit_terms where version = 'credit-2026-12-2'),
  'its clause 4 says oldest first, both ways, for every line the place holds');

select is(
  (select replace(replace(n.text,
            '(version credit-2026-12-2)', '(version credit-2026-12)'),
            'frees your oldest line first. This order applies to every line your place holds, including lines signed under earlier terms.',
            'frees your newest line first.')
     from public.credit_terms n where n.version = 'credit-2026-12-2'),
  (select text from public.credit_terms where version = 'credit-2026-12'),
  'the two versions differ in the title''s version and clause 4, nothing else');

-- ━━━ A line signed at the old version keeps running ━━━━━━━━━━━━━━━━━━━━━━━

insert into auth.users (id) values ('00000000-0000-4000-8000-0000000a5637');
insert into public.consumers (id) values ('00000000-0000-4000-8000-0000000a5637');
insert into public.places (id, slug, status, content_status, currency, name) values
  ('00000000-0000-4000-8000-000000015637', 'mesita-5637-terms', 'active', 'generating', 'MXN', 'Terms Probe');
insert into public.place_payment_accounts (place_id, stripe_account_id, livemode, charges_enabled)
values ('00000000-0000-4000-8000-000000015637', 'acct_test_5637', false, true);

-- A signed line as the request EF writes it, at the version it was shown.
create or replace function pg_temp.request(p_version text, p_local bigint, p_signed_at timestamptz)
returns uuid language sql as $$
  insert into public.place_credit_lines (place_id, livemode, request_id, usd_cents, currency, fx_rate, fx_date,
                                         fx_source, local_cents, fee_min_bps, fee_max_bps, fee_bps,
                                         terms_version, text_sha256, status, signed_at)
  values ('00000000-0000-4000-8000-000000015637', false, gen_random_uuid(), 100000, 'mxn', 18, current_date,
          'ecb', p_local, 200, 1000, 500,
          p_version, (select sha256 from public.credit_terms where version = p_version),
          'pending', p_signed_at)
  returning id
$$;

create temp table old_line as select pg_temp.request('credit-2026-12', 1800000, now() - interval '2 days') as id;
select public.admin_decide_credit_line((select id from old_line), 'approve', null, '00000000-0000-4000-8000-0000000a5637', 'standard');
-- MESITA-6751: live once the owner accepts it, at the version accepted.
select is(
  public.place_credit_line_accept((select id from old_line), '00000000-0000-4000-8000-000000015637', false, 18, current_date, 'ecb',
                                 1800000, 'credit-2026-12', '00000000-0000-4000-8000-0000000a5637', null, null, null) ->> 'limit_after_cents',
  '1800000', 'a line accepted at credit-2026-12 is live');

create temp table new_line as select pg_temp.request('credit-2026-12-2', 1750000, now()) as id;
select is(
  (select array[terms_version, text_sha256] from public.place_credit_lines where id = (select id from new_line)),
  array['credit-2026-12-2', (select sha256 from public.credit_terms where version = 'credit-2026-12-2')],
  'a new signature stores the new version and its sha256');

select public.admin_decide_credit_line((select id from new_line), 'approve', null, '00000000-0000-4000-8000-0000000a5637', 'standard');
select is(
  public.place_credit_line_accept((select id from new_line), '00000000-0000-4000-8000-000000015637', false, 18, current_date, 'ecb',
                                 1750000, 'credit-2026-12-2', '00000000-0000-4000-8000-0000000a5637', null, null, null) ->> 'limit_after_cents',
  '3550000', 'the new line adds to the old one: the limit is both');

select is(
  (select array[status, terms_version, (ended_at is null)::text] from public.place_credit_lines where id = (select id from old_line)),
  array['approved', 'credit-2026-12', 'true'],
  'the old line is not ended and keeps the version it was signed at');

select is(
  (select array_agg(line_id order by seq) from public.place_credit_line_chain('00000000-0000-4000-8000-000000015637', false)),
  array[(select id from old_line), (select id from new_line)],
  'the chain holds both, the oldest first');

select * from finish();
rollback;
