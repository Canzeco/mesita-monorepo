-- MESITA-5906 — a closed place stays closed, Admin's credit tables add up,
-- and a purchase under review cannot block a guest forever.
--
-- What a failure here would cost: a closed place sells vouchers or opens
-- bills again while its closed stamp says it is closed (money taken for a
-- place that owes Mesita); Pato approves a line looking at Earlier lines that
-- do not add up to what the place owes; a guest whose purchase went to review
-- can never buy that voucher at that place again.
--
-- Fixture places (MXN, test mode): C is closed and reopened; L has two
-- lines, the older one ended while it still holds more than the live line's
-- room; T has a guest whose purchase is under review. Every id ends in 5906.

begin;

create extension if not exists pgtap with schema public;

select plan(19);

insert into auth.users (id, email) values
  ('00000000-0000-4000-8000-0000000a5906', 'staff-5906@mesita.test'),
  ('00000000-0000-4000-8000-0000000b5906', null);
insert into public.consumers (id) values ('00000000-0000-4000-8000-0000000b5906');
insert into public.places (id, slug, status, content_status, currency, name) values
  ('00000000-0000-4000-8000-000000015906', 'mesita-5906-closed', 'active', 'generating', 'MXN', 'Stays Closed Probe'),
  ('00000000-0000-4000-8000-000000025906', 'mesita-5906-lines', 'active', 'generating', 'MXN', 'Lines Probe'),
  ('00000000-0000-4000-8000-000000035906', 'mesita-5906-twin', 'active', 'generating', 'MXN', 'Review Probe');
insert into public.place_payment_accounts (place_id, stripe_account_id, livemode, charges_enabled)
values ('00000000-0000-4000-8000-000000025906', 'acct_test_5906', false, true);

-- ━━━ Service role only ━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━

select ok(
  has_function_privilege('service_role', 'public.admin_reopen_place(uuid, uuid, text)', 'execute')
    and not has_function_privilege('anon', 'public.admin_reopen_place(uuid, uuid, text)', 'execute')
    and not has_function_privilege('authenticated', 'public.admin_reopen_place(uuid, uuid, text)', 'execute'),
  'reopen is service role only');

-- ━━━ A closed place stays closed ━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━

select is(
  public.admin_close_place('00000000-0000-4000-8000-000000015906', '00000000-0000-4000-8000-0000000a5906', 'Gone') ->> 'ok',
  'true', 'Mesita closes place C');

select throws_like(
  $$update public.place_settings set admin_vouchers_off = false where place_id = '00000000-0000-4000-8000-000000015906'$$,
  'place_closed%', 'turning vouchers back on at a closed place is refused');
select throws_like(
  $$update public.place_settings set admin_pay_off = false, admin_offers_note = null where place_id = '00000000-0000-4000-8000-000000015906'$$,
  'place_closed%', 'turning Pay Bill back on at a closed place is refused, so a bill open stays refused (pay-bill.ts reads admin_pay_off)');
select throws_like(
  $$insert into public.place_settings (place_id, admin_vouchers_off, admin_pay_off) values ('00000000-0000-4000-8000-000000015906', false, false)
    on conflict (place_id) do update set admin_vouchers_off = false, admin_pay_off = false$$,
  'place_closed%', 'an upsert that turns both back on is refused too');
select is((select admin_pay_off from public.place_settings where place_id = '00000000-0000-4000-8000-000000015906'), true,
  'after the refusals Pay Bill is still off');
select lives_ok(
  $$update public.place_settings set reservations_enabled = false where place_id = '00000000-0000-4000-8000-000000015906'$$,
  'the owner''s own switches are not checked');

select is(
  public.admin_reopen_place('00000000-0000-4000-8000-000000025906', '00000000-0000-4000-8000-0000000a5906', 'x') ->> 'code',
  'not_closed', 'an open place cannot be reopened');
select is(
  public.admin_reopen_place('00000000-0000-4000-8000-000000015906', '00000000-0000-4000-8000-0000000a5906', '  ') ->> 'code',
  'note_required', 'a reopen needs a note');

create temp table reopened as
  select public.admin_reopen_place('00000000-0000-4000-8000-000000015906', '00000000-0000-4000-8000-0000000a5906', 'Back in business') as r;
select is((select r ->> 'ok' from reopened), 'true', 'Mesita reopens place C');
select ok(
  (select closed_at is null and closed_by is null and closed_note is null from public.places where id = '00000000-0000-4000-8000-000000015906'),
  'reopen clears the three closure columns');
select ok(
  (select admin_vouchers_off and admin_pay_off from public.place_settings where place_id = '00000000-0000-4000-8000-000000015906'),
  'reopen leaves both of Mesita''s switches off');
select lives_ok(
  $$update public.place_settings set admin_vouchers_off = false, admin_pay_off = false where place_id = '00000000-0000-4000-8000-000000015906'$$,
  'once reopened, Admin can turn the switches back on');

-- ━━━ Earlier lines add up to outstanding ━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━

-- L1, MX$1,000.00, the oldest; L2, MX$500.00, granted a day later.
insert into public.place_credit_lines (id, place_id, livemode, request_id, currency, fx_source, local_cents,
                                       fee_min_bps, fee_max_bps, fee_bps, terms_version, text_sha256, status,
                                       decided_at, signed_at)
select v.id, '00000000-0000-4000-8000-000000025906', false, gen_random_uuid(), 'MXN', 'manual', v.cents, 500, 500, 500,
       'legacy-2026-12', (select sha256 from public.credit_terms where version = 'legacy-2026-12'), 'approved',
       now() - v.age, now() - v.age
  from (values ('00000000-0000-4000-8000-0000001a5906'::uuid, 100000::bigint, interval '2 days'),
               ('00000000-0000-4000-8000-0000002a5906'::uuid, 50000::bigint, interval '1 day')) v(id, cents, age);

-- MX$900.00 issued: it fills the oldest line with room, L1.
with p as (
  insert into public.wallet_purchases (consumer_id, place_id, amount_cents, currency, status, livemode,
                                       stripe_account_id, voucher, bonus_cents, application_fee_cents, paid_at)
  values ('00000000-0000-4000-8000-0000000b5906', '00000000-0000-4000-8000-000000025906', 90000, 'mxn', 'paid', false,
          'acct_test_5906', 'voucher_1000', 0, 0, now())
  returning id
)
insert into public.wallet_entries (consumer_id, place_id, kind, amount_cents, currency, purchase_id, livemode)
select '00000000-0000-4000-8000-0000000b5906', '00000000-0000-4000-8000-000000025906', 'voucher', 90000, 'mxn', p.id, false from p;

-- L1 ends while it still holds MX$900.00: more than L2's MX$500.00 of room.
update public.place_credit_lines
   set ended_at = now(), ended_by = '00000000-0000-4000-8000-0000000a5906', end_note = 'Paid down later'
 where id = '00000000-0000-4000-8000-0000001a5906';

create temp table admin_lines as
  select l from jsonb_array_elements(public.admin_credit_lines(false) -> 'lines') l
   where l ->> 'place_id' = '00000000-0000-4000-8000-000000025906';

select is((select (l ->> 'outstanding_cents')::bigint from admin_lines limit 1), 90000::bigint, 'the place owes MX$900.00');
select is((select (l ->> 'used_cents')::bigint from admin_lines where l ->> 'id' = '00000000-0000-4000-8000-0000002a5906'),
  50000::bigint, 'the live line is used to its MX$500.00');
select is((select (l ->> 'unlined_cents')::bigint from admin_lines where l ->> 'id' = '00000000-0000-4000-8000-0000002a5906'),
  40000::bigint, 'the MX$400.00 no live line holds is answered as unlined_cents');
select is(
  (select coalesce(sum((l ->> 'used_cents')::bigint), 0) from admin_lines)
    + (select (l ->> 'unlined_cents')::bigint from admin_lines limit 1),
  (select (l ->> 'outstanding_cents')::bigint from admin_lines limit 1)::numeric,
  'Earlier lines'' used plus the remainder equals outstanding');

-- ━━━ A never-paid review blocks for 24 hours, not forever ━━━━━━━━━━━━━━━━━━

insert into public.place_credit_lines (place_id, livemode, request_id, currency, fx_source, local_cents,
                                       fee_min_bps, fee_max_bps, fee_bps, terms_version, text_sha256, status, decided_at)
values ('00000000-0000-4000-8000-000000035906', false, gen_random_uuid(), 'MXN', 'manual', 10000000, 500, 500, 500,
        'legacy-2026-12', (select sha256 from public.credit_terms where version = 'legacy-2026-12'), 'approved', now());

create function pg_temp.buy(p_request uuid) returns jsonb language sql as $$
  select public.wallet_open_purchase(
    jsonb_build_object('consumer_id', '00000000-0000-4000-8000-0000000b5906', 'place_id', '00000000-0000-4000-8000-000000035906',
                       'amount_cents', 10000, 'currency', 'mxn', 'livemode', false, 'stripe_account_id', 'acct_test_5906',
                       'voucher', 'voucher_200', 'bonus_cents', 1000, 'application_fee_cents', 500, 'pay_source', 'card',
                       'request_id', p_request),
    '[]'::jsonb, null)
$$;

create temp table review_buy as
  select (pg_temp.buy('00000000-0000-4000-8000-0000003a5906') ->> 'purchase_id')::uuid as id;
-- The settle gave up two hours in: under review, never paid.
update public.wallet_purchases set status = 'needs_review', created_at = now() - interval '2 hours'
 where id = (select id from review_buy);
select is(pg_temp.buy('00000000-0000-4000-8000-0000004a5906') ->> 'twin', 'true',
  'within 24 hours, a new tap is still answered the purchase under review');

update public.wallet_purchases set created_at = now() - interval '25 hours' where id = (select id from review_buy);
select is(pg_temp.buy('00000000-0000-4000-8000-0000005a5906') ->> 'ok', 'true',
  'after 24 hours the purchase under review no longer blocks: the guest buys again');

select * from finish();
rollback;
