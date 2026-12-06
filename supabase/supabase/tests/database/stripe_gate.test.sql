-- MESITA-3599 — Mesita Pay (pay_cards) and every Prepaid Voucher need the place's Stripe
-- account to take cards (Pato, 2026-11-10: "neither Mesita Pay nor Mesita
-- Payments can be enabled without the Stripe Account"). Mesita Pay defaults
-- Off; turning Off never needs Stripe; Cash Payments is independent of
-- Stripe. Mesita Prepayments (MESITA-3597) needs it too. Cashback
-- (loyalty_cards) is off in the MVP (MESITA-5145): refused, Stripe or not.

begin;

create extension if not exists pgtap with schema public;

select plan(13);

insert into auth.users (id) values ('00000000-0000-4000-8000-0000000b3599');
insert into public.places (id, slug, status, content_status, currency, name) values
  ('00000000-0000-4000-8000-000000013599', 'mesita-3599-probe', 'active', 'generating', 'MXN', 'Stripe Gate Probe');
update public.place_google set google_name = 'Stripe Gate Probe' where place_id = '00000000-0000-4000-8000-000000013599';
-- The signer is a foreign key to auth.users (MESITA-6196).
insert into auth.users (id) values ('00000000-0000-4000-8000-0000000b3599') on conflict (id) do nothing;
insert into public.loyalty_cards_contracts (place_id, signed_by, signer_role, terms_version, text_sha256)
values ('00000000-0000-4000-8000-000000013599', '00000000-0000-4000-8000-0000000b3599', 'owner', 'draft-2026-11', repeat('0', 64));

-- ━━━ No Stripe account ━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━

select throws_ok(
  $$insert into public.place_settings (place_id, pay_cards) values ('00000000-0000-4000-8000-000000013599', true)$$,
  '23514', null, 'Mesita Pay is never born On without Stripe');

-- (the place_settings row exists from the place's birth, MESITA-5494)

select is(
  (select pay_cards from public.place_settings where place_id = '00000000-0000-4000-8000-000000013599'),
  false, 'Mesita Pay defaults Off');

select throws_ok(
  $$update public.place_settings set loyalty_cards = true where place_id = '00000000-0000-4000-8000-000000013599'$$,
  '23514', null, 'Cashback (loyalty_cards) On is refused (off in the MVP, MESITA-5145)');
select lives_ok(
  $$update public.place_settings set cash_payments = true
     where place_id = '00000000-0000-4000-8000-000000013599'$$,
  'Cash Payments does not need Stripe');

select throws_ok(
  $$update public.place_settings set pay_cards = true where place_id = '00000000-0000-4000-8000-000000013599'$$,
  '23514', null, 'Mesita Pay On without Stripe is refused');
select throws_ok(
  $$update public.place_settings set voucher_200 = true where place_id = '00000000-0000-4000-8000-000000013599'$$,
  '23514', null, 'a voucher On without Stripe is refused');
select throws_ok(
  $$update public.place_settings set prepayments = true where place_id = '00000000-0000-4000-8000-000000013599'$$,
  '23514', null, 'Mesita Prepayments On without Stripe is refused (MESITA-3597)');

-- ━━━ An account that cannot charge yet ━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━

insert into public.place_payment_accounts (place_id, stripe_account_id, livemode, charges_enabled)
values ('00000000-0000-4000-8000-000000013599', 'acct_test_3599', false, false);

select throws_ok(
  $$update public.place_settings set pay_cards = true where place_id = '00000000-0000-4000-8000-000000013599'$$,
  '23514', null, 'an account still onboarding does not let Mesita Pay on');

-- ━━━ The account takes cards ━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━

update public.place_payment_accounts set charges_enabled = true where place_id = '00000000-0000-4000-8000-000000013599';

select lives_ok(
  $$update public.place_settings set pay_cards = true, voucher_200 = true
     where place_id = '00000000-0000-4000-8000-000000013599'$$,
  'with charges enabled, Mesita Pay and a voucher turn on');

-- Stripe pauses charges: the stored switches stay (money-state hides them
-- from guests), an unrelated save still works, and Off always works.
update public.place_payment_accounts set charges_enabled = false where place_id = '00000000-0000-4000-8000-000000013599';

select lives_ok(
  $$update public.place_settings set cash_payments = false where place_id = '00000000-0000-4000-8000-000000013599'$$,
  'an unrelated save never re-checks Stripe');
select lives_ok(
  $$update public.place_settings set pay_cards = false, voucher_200 = false
     where place_id = '00000000-0000-4000-8000-000000013599'$$,
  'turning Off never needs Stripe');
select throws_ok(
  $$update public.place_settings set pay_cards = true where place_id = '00000000-0000-4000-8000-000000013599'$$,
  '23514', null, 'once Stripe stops charging, Mesita Pay cannot turn back on');
select is(
  (select loyalty_cards from public.place_settings where place_id = '00000000-0000-4000-8000-000000013599'),
  false, 'Cashback never turned on, Stripe or not (MESITA-5145)');

select * from finish();
rollback;
