
-- MESITA-5124 — one Cashback line: every paid bill here earns the place's one
-- rate (returning_bps), a guest's first bill like every later one, read by
-- pay_bill_quote and the cashback granted when a bill is paid. welcome_bps holds 0 and accepts
-- only 0 (two lines, Welcome and Returning, from MESITA-5072; VIP is deleted,
-- MESITA-5455). The Welcome offer is the Welcome voucher. MESITA-5134:
-- the rate is the package's (cashback_defaults) for every place; the place
-- columns are parked, wide CHECKs only, never read.

begin;

create extension if not exists pgtap with schema public;

select plan(10);

insert into auth.users (id) values
  ('00000000-0000-4000-8000-0000000a4789'),
  ('00000000-0000-4000-8000-0000000b4789'),
  ('00000000-0000-4000-8000-0000000f4789');
-- a and b: two guests, each on a first bill here.
insert into public.consumers (id) values
  ('00000000-0000-4000-8000-0000000a4789'),
  ('00000000-0000-4000-8000-0000000b4789');
insert into public.places (id, slug, status, content_status, currency, name) values
  ('00000000-0000-4000-8000-000000014789', 'mesita-5072-probe', 'active', 'generating', 'MXN', 'One Line Probe');
update public.place_google set google_name = 'One Line Probe' where place_id = '00000000-0000-4000-8000-000000014789';
-- A parked place row saying 10% (Small at +20%): never read since MESITA-5134.
insert into public.place_cashback_settings (place_id, returning_bps, small_bonus_bps)
values ('00000000-0000-4000-8000-000000014789', 1000, 2000);

select throws_ok(
  $$update public.place_cashback_settings set welcome_bps = 1000 where place_id = '00000000-0000-4000-8000-000000014789'$$,
  '23514', null, 'a Welcome cashback rate is refused: Welcome is a voucher');
select is(
  (select welcome_bonus_bps from public.place_cashback_settings where place_id = '00000000-0000-4000-8000-000000014789'),
  5000, 'a parked Welcome bonus defaults to the package''s +50% (MESITA-5134)');
update public.place_cashback_settings set welcome_bonus_bps = 6000 where place_id = '00000000-0000-4000-8000-000000014789';
select throws_ok(
  $$update public.place_cashback_settings set welcome_bonus_bps = 10001 where place_id = '00000000-0000-4000-8000-000000014789'$$,
  '23514', null, 'a parked column keeps a wide CHECK: 0 to 100%');

select lives_ok(
  $$update public.place_cashback_settings set small_bonus_bps = 1000 where place_id = '00000000-0000-4000-8000-000000014789'$$,
  'the ladder lives on the package row now, not on the parked columns (MESITA-5134)');
select is(
  (select r.welcome_bps from public.place_cashback_rates('00000000-0000-4000-8000-000000014789') r),
  0, 'place_cashback_rates reads Welcome as 0');

-- The quote names the one line: a first bill is not a line of its own.
select is(
  public.pay_bill_quote('00000000-0000-4000-8000-0000000a4789', '00000000-0000-4000-8000-000000014789', 'mxn', false, 50000, 0)->>'line',
  'returning', 'a first bill quotes the one Cashback line');
select is(
  public.pay_bill_quote('00000000-0000-4000-8000-0000000b4789', '00000000-0000-4000-8000-000000014789', 'mxn', false, 50000, 0)->>'line',
  'returning', 'another guest''s first bill quotes the one Cashback line');

-- The signer is a foreign key to auth.users (MESITA-6196).
insert into auth.users (id) values ('00000000-0000-4000-8000-0000000f4789') on conflict (id) do nothing;
insert into public.loyalty_cards_contracts (place_id, signed_by, signer_role, terms_version, text_sha256)
values ('00000000-0000-4000-8000-000000014789', '00000000-0000-4000-8000-0000000f4789', 'owner', 'draft-2026-11', repeat('0', 64));
insert into public.place_payment_accounts (place_id, stripe_account_id, livemode, charges_enabled)
values ('00000000-0000-4000-8000-000000014789', 'acct_test_4789', false, true);
-- MESITA-5145: Cashback is off in the MVP (the guard refuses loyalty_cards);
-- these bills were accepted before the switch, with the package's 5 % frozen.
-- ── Where a paid bill and its cashback live (MESITA-5505: the only lines that
-- know) ──
-- A MX$100 cash bill paid at p_at with a frozen line and rate: its cashback is
-- granted as it is paid.
create function pg_temp.paid(p_id uuid, p_consumer uuid, p_at timestamptz, p_line text, p_bps integer)
returns void language plpgsql as $$
begin
  insert into public.pay_bills (id, consumer_id, place_id, livemode, currency, status, version, bill_cents, tip_cents,
                                quote, staff_key_hash, deadline_at, expires_at, tender, credit_cents, cash_cents, card_cents,
                                held_at, cashback_line, cashback_bps)
  values (p_id, p_consumer, '00000000-0000-4000-8000-000000014789', false, 'mxn', 'accepted', 1, 10000, 0,
          '{}'::jsonb, repeat('d', 64), p_at + interval '10 minutes', p_at + interval '10 minutes', 'cash', 0, 10000, 0,
          p_at, p_line, p_bps);
  perform public.pay_bill_pay(p_id, p_at);
end $$;
create function pg_temp.back(p_id uuid) returns text language sql as $$
  select reason || ':' || amount_cents from public.wallet_entries where bill_id = p_id and kind = 'cashback'; $$;

select pg_temp.paid('00000000-0000-4000-8000-0000000e4789', '00000000-0000-4000-8000-0000000a4789', now(), null, 500);
select is(pg_temp.back('00000000-0000-4000-8000-0000000e4789'),
  'returning:500', 'a first paid bill earns its frozen package rate, not the parked 10%: MX$5 on MX$100');

select pg_temp.paid('00000000-0000-4000-8000-000000104789', '00000000-0000-4000-8000-0000000a4789', now() + interval '1 minute', null, 500);
select is(pg_temp.back('00000000-0000-4000-8000-000000104789'),
  'returning:500', 'a later bill earns the same: MX$5 on MX$100');

-- A bill frozen at Welcome before MESITA-5124 keeps the line and rate too.
select pg_temp.paid('00000000-0000-4000-8000-000000124789', '00000000-0000-4000-8000-0000000b4789', now() + interval '3 minutes', 'welcome', 2000);
select is(pg_temp.back('00000000-0000-4000-8000-000000124789'),
  'welcome:2000', 'a frozen Welcome rate is honoured as accepted');

select * from finish();
rollback;
