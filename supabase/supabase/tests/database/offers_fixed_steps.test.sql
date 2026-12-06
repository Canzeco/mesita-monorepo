-- MESITA-4717 — the Offers steps are the money's steps. Prepay: what the
-- guest paid lands with its bonus 3 hours later; a refund inside those hours
-- never eats other credit. Pay: cashback lands 1 hour after the bill, on cash
-- and card only. (Post, the Instagram story reward, was removed by
-- MESITA-4766; its cases went with it.)

begin;

create extension if not exists pgtap with schema public;

select plan(13);

insert into auth.users (id) values
  ('00000000-0000-4000-8000-0000000a4717'),
  ('00000000-0000-4000-8000-0000000b4717'),
  ('00000000-0000-4000-8000-0000000c4717');
insert into public.consumers (id) values
  ('00000000-0000-4000-8000-0000000a4717'),
  ('00000000-0000-4000-8000-0000000b4717');
-- MESITA-4746: a story pays only a guest with the followers badge (public,
-- more than 1,000 followers). Both story guests wear it; d does not.
insert into public.consumer_instagram (consumer_id, instagram_verified_at, instagram_followers_count, instagram_synced_at) values
  ('00000000-0000-4000-8000-0000000a4717', now(), 5000, now()),
  ('00000000-0000-4000-8000-0000000b4717', now(), 5000, now());
insert into auth.users (id) values ('00000000-0000-4000-8000-0000000d4747');
insert into public.consumers (id) values ('00000000-0000-4000-8000-0000000d4747');
insert into public.consumer_instagram (consumer_id, instagram_verified_at, instagram_followers_count, instagram_synced_at)
values ('00000000-0000-4000-8000-0000000d4747', now(), 500, now());
insert into public.places (id, slug, status, content_status, currency, name) values
  ('00000000-0000-4000-8000-000000014717', 'mesita-4717-probe', 'active', 'generating', 'MXN', 'Steps Probe');
update public.place_google set google_name = 'Steps Probe' where place_id = '00000000-0000-4000-8000-000000014717';
-- The signer is a foreign key to auth.users (MESITA-6196).
insert into auth.users (id) values ('00000000-0000-4000-8000-0000000c4717') on conflict (id) do nothing;
insert into public.loyalty_cards_contracts (place_id, signed_by, signer_role, terms_version, text_sha256)
values ('00000000-0000-4000-8000-000000014717', '00000000-0000-4000-8000-0000000c4717', 'owner', 'draft-2026-11', repeat('0', 64));
insert into public.place_payment_accounts (place_id, stripe_account_id, livemode, charges_enabled)
values ('00000000-0000-4000-8000-000000014717', 'acct_test_4717', false, true);
-- MESITA-5145: Cashback is off in the MVP (the guard refuses loyalty_cards);
-- the bill below carries a frozen rate, as a tab accepted before the switch.

-- ━━━ Prepay, a caller passing one 3-hour time: both lines land then ━━━━━━━━
-- (MESITA-5145's paid-now split is prepay_only.test.sql.)

insert into public.wallet_purchases (id, consumer_id, place_id, amount_cents, currency, status, stripe_account_id,
                                     voucher, bonus_cents, application_fee_cents, stripe_checkout_session_id)
values ('00000000-0000-4000-8000-0000000d4717', '00000000-0000-4000-8000-0000000a4717',
        '00000000-0000-4000-8000-000000014717', 20000, 'mxn', 'open', 'acct_test_4717',
        'voucher_200', 2000, 1000, 'cs_test_4717');

select is(
  wallet_credit_purchase('00000000-0000-4000-8000-0000000d4717', 'pi_test_4717', now() + interval '3 hours') ->> 'outcome',
  'credited', 'a paid voucher is credited');

select is(
  (select count(*)::int from public.wallet_entries
    where purchase_id = '00000000-0000-4000-8000-0000000d4717' and available_at = now() + interval '3 hours'),
  2, 'both lines (what was paid and the bonus) land at p_available_at');

select is(
  (select available_cents from wallet_balance('00000000-0000-4000-8000-0000000a4717', '00000000-0000-4000-8000-000000014717', 'mxn', false, now())),
  0, 'nothing is spendable before the 3 hours');

select is(
  (select pending_cents from wallet_balance('00000000-0000-4000-8000-0000000a4717', '00000000-0000-4000-8000-000000014717', 'mxn', false, now())),
  22000, 'all of it (price + bonus) is pending');

select is(
  (select available_cents from wallet_balance('00000000-0000-4000-8000-0000000a4717', '00000000-0000-4000-8000-000000014717', 'mxn', false, now() + interval '3 hours')),
  22000, 'and all of it lands together');

-- A refund inside the 3 hours: other credit at the place is untouched.
insert into public.wallet_purchases (id, consumer_id, place_id, amount_cents, currency, status, stripe_account_id,
                                     voucher, bonus_cents, application_fee_cents, stripe_checkout_session_id)
values ('00000000-0000-4000-8000-0000000e4717', '00000000-0000-4000-8000-0000000a4717',
        '00000000-0000-4000-8000-000000014717', 10000, 'mxn', 'open', 'acct_test_4717',
        null, 0, 0, 'cs_test_4717b');
do $$ begin
  perform wallet_credit_purchase('00000000-0000-4000-8000-0000000e4717', 'pi_test_4717b', now() - interval '1 minute', now() - interval '1 minute');
end $$;

select is(
  (select available_cents from wallet_balance('00000000-0000-4000-8000-0000000a4717', '00000000-0000-4000-8000-000000014717', 'mxn', false, now())),
  10000, 'probe: MX$100 of other credit is available');

select is(
  wallet_refund_purchase('00000000-0000-4000-8000-0000000d4717', 10000) ->> 'outcome',
  'applied', 'half the voucher is refunded inside the 3 hours');

select is(
  (select available_cents from wallet_balance('00000000-0000-4000-8000-0000000a4717', '00000000-0000-4000-8000-000000014717', 'mxn', false, now())),
  10000, 'the reversal waits with the purchase: other credit stays spendable');

select is(
  (select available_cents from wallet_balance('00000000-0000-4000-8000-0000000a4717', '00000000-0000-4000-8000-000000014717', 'mxn', false, now() + interval '3 hours')),
  10000 + 22000 - 11000, 'after landing: the other credit plus what was not refunded');

select is(
  wallet_refund_purchase('00000000-0000-4000-8000-0000000e4717', 5000) ->> 'outcome',
  'applied', 'a refund of a purchase that already landed');

select is(
  (select available_at <= now() from public.wallet_entries
    where purchase_id = '00000000-0000-4000-8000-0000000e4717' and kind = 'reversal'),
  true, 'its reversal is available at once, as before');

-- ━━━ Pay: cashback 1 hour after the bill, cash and card only ━━━━━━━━━━━━━━━━

-- A bill accepted with its frozen rate, paid at p_at by the one transition
-- that pays (pay_bill_pay, MESITA-5452): p_cash is what the guest paid outside,
-- tip included; the rest of the bill was credit.
create function pg_temp.paid_bill(p_id uuid, p_place uuid, p_consumer uuid, p_bill integer, p_tip integer,
    p_cash integer, p_bps integer, p_at timestamptz default now()) returns jsonb language plpgsql as $$
begin
  insert into public.pay_bills (id, consumer_id, place_id, livemode, currency, status, version, bill_cents, tip_cents, quote,
                                staff_key_hash, deadline_at, expires_at, tender, credit_cents, cash_cents, card_cents,
                                held_at, cashback_line, cashback_bps)
  values (p_id, p_consumer, p_place, false, 'mxn', 'accepted', 1, p_bill, p_tip, '{}'::jsonb, repeat('d', 64),
          p_at + interval '10 minutes', p_at + interval '10 minutes', case when p_cash > 0 then 'cash' else 'credits' end,
          p_bill + p_tip - p_cash, p_cash, 0, p_at, 'returning', p_bps);
  return public.pay_bill_pay(p_id, p_at);
end $$;

select pg_temp.paid_bill('00000000-0000-4000-8000-0000000f4717', '00000000-0000-4000-8000-000000014717',
  '00000000-0000-4000-8000-0000000b4717', 30000, 0, 10000, 500);

select is(
  (select available_at from public.wallet_entries where bill_id = '00000000-0000-4000-8000-0000000f4717' and kind = 'cashback'),
  now() + interval '1 hour', 'cashback lands 1 hour after the bill');

select is(
  (select amount_cents from public.wallet_entries where bill_id = '00000000-0000-4000-8000-0000000f4717' and kind = 'cashback'),
  500, 'Cashback 5% (the one line, MESITA-5124) of the MX$100 paid outside, not of the MX$300 bill (MX$200 was credit)');

select * from finish();
rollback;
