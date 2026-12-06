-- MESITA-3589 — the Place states of Main §10, the money and legal guards.
-- The Loyalty Cards Agreement is EF-only and one live per place; Cashback
-- (loyalty_cards) is off in the MVP and refused with cashback_off: first
-- (MESITA-5145); since MESITA-5134 each voucher is its own switch and needs the
-- agreement itself (Cashback, loyalty_cards, no longer gates it);
-- ending the contract turns Loyalty Cards and the
-- vouchers off.

begin;

create extension if not exists pgtap with schema public;

select plan(12);

insert into auth.users (id) values ('00000000-0000-4000-8000-0000000a3589'), ('00000000-0000-4000-8000-0000000b3589');
insert into public.consumers (id) values ('00000000-0000-4000-8000-0000000a3589');
insert into public.places (id, slug, status, content_status, currency, name) values
  ('00000000-0000-4000-8000-000000013589', 'mesita-3589-probe', 'active', 'generating', 'MXN', 'Place States Probe');
update public.place_google set google_name = 'Place States Probe' where place_id = '00000000-0000-4000-8000-000000013589';
-- A Stripe account that takes cards: the vouchers need it
-- (MESITA-3599, stripe_gate.test.sql), so the guards below are the ones tested.
insert into public.place_payment_accounts (place_id, stripe_account_id, livemode, charges_enabled)
values ('00000000-0000-4000-8000-000000013589', 'acct_test_3589', false, true);

-- ━━━ Access ━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━

select ok(
  (select relrowsecurity from pg_class where oid = 'public.loyalty_cards_contracts'::regclass)
  and not has_table_privilege('anon', 'public.loyalty_cards_contracts', 'SELECT')
  and not has_table_privilege('authenticated', 'public.loyalty_cards_contracts', 'SELECT')
  and not has_table_privilege('authenticated', 'public.loyalty_cards_contracts', 'INSERT'),
  'the contract is EF-only: row level security on, no client reads or writes');

-- ━━━ Loyalty Cards needs the contract ━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━

select throws_ok(
  $$insert into public.place_settings (place_id, loyalty_cards) values ('00000000-0000-4000-8000-000000013589', true)$$,
  '23514', 'cashback_off: Cashback is off in the MVP',
  'Cashback On is refused with cashback_off first, before the contract check (MESITA-5145)');

-- (the place_settings row exists from the place's birth, MESITA-5494)

select throws_ok(
  $$update public.place_settings set voucher_200 = true where place_id = '00000000-0000-4000-8000-000000013589'$$,
  '23514', null, 'a voucher On without a signed agreement is refused (MESITA-5134)');

-- The signer is a foreign key to auth.users (MESITA-6196).
insert into auth.users (id) values ('00000000-0000-4000-8000-0000000b3589') on conflict (id) do nothing;
insert into public.loyalty_cards_contracts (place_id, signed_by, signer_role, terms_version, text_sha256)
values ('00000000-0000-4000-8000-000000013589', '00000000-0000-4000-8000-0000000b3589', 'owner', 'draft-2026-11', repeat('0', 64));

select throws_ok(
  $$insert into public.loyalty_cards_contracts (place_id, signed_by, signer_role, terms_version, text_sha256)
    values ('00000000-0000-4000-8000-000000013589', '00000000-0000-4000-8000-0000000b3589', 'owner', 'draft-2026-11', repeat('0', 64))$$,
  '23505', null, 'a place has one live contract');

select lives_ok(
  $$update public.place_settings set prepayments = true, voucher_200 = true where place_id = '00000000-0000-4000-8000-000000013589'$$,
  'signed: a voucher turns on without Cashback, each offer its own switch (MESITA-5134)');

select throws_ok(
  $$update public.place_settings set loyalty_cards = true, prepayments = true, voucher_200 = true
     where place_id = '00000000-0000-4000-8000-000000013589'$$,
  '23514', 'cashback_off: Cashback is off in the MVP',
  'signed and charging: Cashback is still refused, off in the MVP (MESITA-5145)');

-- ━━━ Mesita Payments ━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━

select lives_ok(
  $$update public.place_settings set pay_cards = false
     where place_id = '00000000-0000-4000-8000-000000013589'$$,
  'Mesita Payments turns Off');

-- ━━━ Ending the contract ━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━

select throws_ok(
  $$update public.loyalty_cards_contracts set terms_version = 'edited' where place_id = '00000000-0000-4000-8000-000000013589'$$,
  '23514', null, 'a signature is never edited (append-only)');

update public.loyalty_cards_contracts set ended_at = now(), end_reason = 'test'
 where place_id = '00000000-0000-4000-8000-000000013589';

select is(
  (select (loyalty_cards, prepayments, voucher_200)::text from public.place_settings where place_id = '00000000-0000-4000-8000-000000013589'),
  '(f,f,f)', 'ending the contract turns Loyalty Cards, Mesita Prepayments and the vouchers off');
select throws_ok(
  $$update public.place_settings set prepayments = true, voucher_200 = true where place_id = '00000000-0000-4000-8000-000000013589'$$,
  '23514', null, 'an ended agreement does not let a voucher back on');
select ok(
  (select prepayments = false and voucher_200 = false from public.place_settings where place_id = '00000000-0000-4000-8000-000000013589'),
  'the refused update left the vouchers and Mesita Prepayments Off');
select throws_ok(
  $$update public.place_settings set loyalty_cards = true where place_id = '00000000-0000-4000-8000-000000013589'$$,
  '23514', 'cashback_off: Cashback is off in the MVP', 'an ended contract: Cashback is refused with cashback_off first');

select * from finish();
rollback;
