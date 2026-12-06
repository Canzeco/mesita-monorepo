-- MESITA-4728, MESITA-4831 — one bill earns MX$1,000 at most and there is no
-- once-a-day rule: a second bill the same day earns too, credit and the tip
-- never earn, and one bill still earns once.

begin;

create extension if not exists pgtap with schema public;

select plan(6);

insert into auth.users (id) values
  ('00000000-0000-4000-8000-0000000a4728'),
  ('00000000-0000-4000-8000-0000000c4728');
insert into public.consumers (id) values ('00000000-0000-4000-8000-0000000a4728');
insert into public.places (id, slug, status, content_status, currency, name) values
  ('00000000-0000-4000-8000-000000014728', 'mesita-4728-probe', 'active', 'generating', 'MXN', 'Back Probe');
update public.place_google set google_name = 'Back Probe' where place_id = '00000000-0000-4000-8000-000000014728';
-- The signer is a foreign key to auth.users (MESITA-6196).
insert into auth.users (id) values ('00000000-0000-4000-8000-0000000c4728') on conflict (id) do nothing;
insert into public.loyalty_cards_contracts (place_id, signed_by, signer_role, terms_version, text_sha256)
values ('00000000-0000-4000-8000-000000014728', '00000000-0000-4000-8000-0000000c4728', 'owner', 'draft-2026-11', repeat('0', 64));
insert into public.place_payment_accounts (place_id, stripe_account_id, livemode, charges_enabled)
values ('00000000-0000-4000-8000-000000014728', 'acct_test_4728', false, true);
-- MESITA-5145: Cashback is off in the MVP (the guard refuses loyalty_cards).
-- These bills were accepted before the switch: each carries its frozen rate,
-- and a frozen rate still earns.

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

-- A MX$50,000 bill paid outside plus a MX$1,000 tip
-- that never earns; the first bill here (one Cashback line, MESITA-5124).
select pg_temp.paid_bill('00000000-0000-4000-8000-0000000d4728', '00000000-0000-4000-8000-000000014728',
  '00000000-0000-4000-8000-0000000a4728', 5000000, 100000, 5100000, 500);

select is(
  (select amount_cents from public.wallet_entries where bill_id = '00000000-0000-4000-8000-0000000d4728' and kind = 'cashback'),
  100000, 'a MX$50,000 bill earns MX$1,000: the ceiling of one bill');
select ok(not has_function_privilege('authenticated', 'public.visit_cashback_cap_cents()', 'execute'), 'guests never call the ceiling');

-- A second bill the same day, half paid with credit.
select pg_temp.paid_bill('00000000-0000-4000-8000-0000000e4728', '00000000-0000-4000-8000-000000014728',
  '00000000-0000-4000-8000-0000000a4728', 40000, 0, 20000, 500, now() + interval '1 minute');

select is(
  (select count(*)::int from public.wallet_entries where bill_id = '00000000-0000-4000-8000-0000000e4728' and kind = 'cashback'),
  1, 'a second bill the same day earns too: no once-a-day rule');

select is(
  (select amount_cents from public.wallet_entries where bill_id = '00000000-0000-4000-8000-0000000e4728' and kind = 'cashback'),
  500 * 20000 / 10000,
  'the frozen rate on the MX$200 paid outside, never on the credit part');

select is(
  (public.pay_bill_pay('00000000-0000-4000-8000-0000000e4728')->>'outcome')
    || (select count(*) from public.wallet_entries where bill_id = '00000000-0000-4000-8000-0000000e4728' and kind = 'cashback'),
  'already1', 'one bill still earns once');

select is(
  (select reason from public.wallet_entries where bill_id = '00000000-0000-4000-8000-0000000d4728' and kind = 'cashback'),
  'returning', 'the first bill earns the one Cashback line, like every later one (MESITA-5124)');

select * from finish();
rollback;
