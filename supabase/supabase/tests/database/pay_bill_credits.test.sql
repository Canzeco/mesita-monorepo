-- MESITA-5553 (Genesis E7) — what paying a bill with credits does, to the cent:
--   · the guest's balance at that place drops by the credit part;
--   · the place's outstanding credits drop by the same;
--   · the place's credit line chain follows the outstanding.
-- Pay (pay_bill_accept) only holds the credit: nothing is owed less until the
-- waiter's Receive (pay_bill_receive) closes the bill. A hold that is freed
-- (pay_bill_end) moves nothing.
--
-- The chain today (MESITA-5409): what is owed fills the OLDEST line first, so
-- a spend empties the NEWEST line first. The oldest line is repaid last. That
-- is not E7's "repays the place's oldest credit line": the assertions below
-- pin today's result, and workstream A2 changes them with the function.
--
-- The concurrent orders are in pay_bill_credits_concurrent.test.sql.

begin;

create extension if not exists pgtap with schema public;

select plan(30);

insert into public.places (id, slug, status, content_status, currency, name) values
  ('00000000-0000-4000-8000-000000015553', 'mesita-5553-credits', 'active', 'generating', 'MXN', 'Credits Probe');
update public.place_google set google_name = 'Credits Probe' where place_id = '00000000-0000-4000-8000-000000015553';

-- Two approved credit lines: the older MX$150, the newer MX$300.
insert into public.place_credit_lines (place_id, livemode, request_id, usd_cents, currency, fx_rate, fx_date,
                                       fx_source, local_cents, fee_min_bps, fee_max_bps, fee_bps,
                                       terms_version, text_sha256, status, signed_at, decided_at)
select '00000000-0000-4000-8000-000000015553', false, gen_random_uuid(), 100000, 'MXN', 18, current_date,
       'ecb', l.local_cents, 200, 1000, 500,
       'credit-2026-12', (select sha256 from public.credit_terms where version = 'credit-2026-12'),
       'approved', l.signed_at, l.signed_at
  from (values (15000, now() - interval '2 days'), (30000, now() - interval '1 day')) l(local_cents, signed_at);

-- ── Where the money is read (the only lines that know) ──
create function pg_temp.guest(p_n integer) returns uuid language sql as $$
  select ('00000000-0000-4000-8000-0000' || lpad(p_n::text, 4, '0') || '5553')::uuid; $$;
-- available|pending|held|spendable, the guest's credit at the place.
create function pg_temp.balance(p_n integer) returns text language sql as $$
  select concat_ws('|', available_cents, pending_cents, held_cents, spendable_cents)
    from public.wallet_balance(pg_temp.guest(p_n), '00000000-0000-4000-8000-000000015553', 'mxn', false); $$;
create function pg_temp.outstanding() returns integer language sql as $$
  select public.wallet_place_outstanding('00000000-0000-4000-8000-000000015553', 'mxn', false); $$;
-- What each line holds, oldest first.
create function pg_temp.chain() returns bigint[] language sql as $$
  select array_agg(used_cents order by seq)
    from public.place_credit_line_chain('00000000-0000-4000-8000-000000015553', false); $$;
-- count|sum of the guest's spends at the place.
create function pg_temp.spends(p_n integer) returns text language sql as $$
  select concat_ws('|', count(*), coalesce(sum(amount_cents), 0)) from public.wallet_entries
   where consumer_id = pg_temp.guest(p_n) and place_id = '00000000-0000-4000-8000-000000015553' and kind = 'spend'; $$;
-- status|tender|credit|cash of a bill.
create function pg_temp.bill(p_bill uuid) returns text language sql as $$
  select concat_ws('|', status, tender, credit_cents, cash_cents) from public.pay_bills where id = p_bill; $$;

-- ── The bill itself, through the functions every caller uses ──
-- A guest with MX$220 of credit at the place (MX$200 paid + MX$20 bonus).
create function pg_temp.arrives(p_n integer) returns void language plpgsql as $$
declare g uuid := pg_temp.guest(p_n);
begin
  insert into auth.users (id) values (g);
  insert into public.consumers (id, first_name) values (g, 'Guest') on conflict do nothing;
  insert into public.wallet_purchases (id, consumer_id, place_id, amount_cents, currency, status, stripe_account_id,
                                       voucher, bonus_cents, application_fee_cents, stripe_checkout_session_id)
  values (g, g, '00000000-0000-4000-8000-000000015553', 20000, 'mxn', 'open', 'acct_test_5553',
          'voucher_200', 2000, 1000, 'cs_test_5553_' || p_n);
  perform public.wallet_credit_purchase(g, 'pi_test_5553_' || p_n, now() - interval '1 minute', now() - interval '1 minute');
end $$;
-- A sent bill for the guest (a fresh QR each time).
create function pg_temp.sent(p_n integer, p_k integer, p_bill integer, p_tip integer) returns uuid language plpgsql as $$
declare h text := repeat(md5('qr5553-' || p_n || '-' || p_k), 2); o jsonb;
begin
  perform public.pay_code_set(pg_temp.guest(p_n), h);
  o := public.pay_bill_open(h, null, '00000000-0000-4000-8000-000000015553', 'mxn', false, repeat('d', 64));
  perform public.pay_bill_send((o->>'bill_id')::uuid, '00000000-0000-4000-8000-000000015553', 0, p_bill, p_tip, repeat('d', 64), 15, now());
  return (o->>'bill_id')::uuid;
end $$;
create function pg_temp.pay(p_n integer, p_bill uuid) returns jsonb language sql as $$
  select public.pay_bill_accept(p_bill, pg_temp.guest(p_n), 1, repeat(md5('tok' || p_bill::text), 2)); $$;
create function pg_temp.take(p_bill uuid) returns jsonb language sql as $$
  select public.pay_bill_receive(p_bill, '00000000-0000-4000-8000-000000015553', 1, repeat('e', 64)); $$;
create function pg_temp.guest_ends(p_n integer, p_bill uuid) returns jsonb language plpgsql as $$
begin
  return public.pay_bill_end(p_bill, 'guest', null, pg_temp.guest(p_n));
end $$;

create temp table s (k text primary key, id uuid);

-- ── Before any bill: two guests hold MX$220 each ──
select pg_temp.arrives(1);
select pg_temp.arrives(2);
select is(pg_temp.balance(1), '22000|0|0|22000', 'the guest has MX$220 at the place');
select is(pg_temp.outstanding(), 44000, 'the place owes both guests: MX$440 outstanding');
select is(pg_temp.chain(), array[15000, 29000]::bigint[], 'what is owed fills the oldest line first');

-- ── 1. Pay then Receive: MX$123.45 of credit and an MX$5 tip in cash ──
insert into s select 'one', pg_temp.sent(1, 1, 12345, 500);
select is((select pg_temp.pay(1, id)->>'status' from s where k = 'one'), 'due', 'the guest''s Pay waits for the waiter');
select is(pg_temp.balance(1), '22000|0|12345|9655', 'Pay holds the credit part: spendable drops, nothing is spent');
select is(pg_temp.spends(1), '0|0', 'no spend while it is held');
select is(pg_temp.outstanding(), 44000, 'a hold does not lower the outstanding');
select is(pg_temp.chain(), array[15000, 29000]::bigint[], 'nor move the chain');

select is((select pg_temp.take(id)->>'outcome' from s where k = 'one'), 'paid', 'the waiter''s Receive closes the bill');
select is((select pg_temp.bill(id) from s where k = 'one'), 'paid|cash|12345|500', 'paid: MX$123.45 in credits, the MX$5 tip outside');
select is(pg_temp.balance(1), '9655|0|0|9655', 'the guest''s balance drops by the credit part, to the cent');
select is(pg_temp.spends(1), '1|-12345', 'one spend, of the credit part');
select is(pg_temp.outstanding(), 31655, 'the place''s outstanding drops by the same MX$123.45');
select is(pg_temp.chain(), array[15000, 16655]::bigint[],
  'the chain today: the spend empties the NEWEST line, the oldest stays full (not oldest-first: A2)');
select is(pg_temp.balance(2), '22000|0|0|22000', 'another guest''s balance at the place does not move');

select is((select pg_temp.take(id)->>'outcome' from s where k = 'one'), 'paid', 'a second Receive is the first');
select is(pg_temp.spends(1) || ' ' || pg_temp.outstanding(), '1|-12345 31655', 'and spends nothing more');

-- ── 2. A hold that is freed moves nothing ──
insert into s select 'two', pg_temp.sent(1, 2, 5000, 0);
select is((select pg_temp.pay(1, id)->>'status' from s where k = 'two'), 'opening', 'a credits-only bill is held');
select is(pg_temp.balance(1), '9655|0|5000|4655', 'MX$50 held');
select is((select pg_temp.guest_ends(1, id)->>'outcome' from s where k = 'two'), 'ended', 'the guest ends it');
select is(pg_temp.balance(1), '9655|0|0|9655', 'the hold is free: the balance is what it was');
select is(pg_temp.spends(1) || ' ' || pg_temp.outstanding() || ' ' || pg_temp.chain()::text, '1|-12345 31655 {15000,16655}',
  'no spend, the same outstanding, the same chain');

-- ── 3. Receive then Pay: a bill larger than the balance spends all of it ──
insert into s select 'three', pg_temp.sent(1, 3, 20000, 0);
select is((select pg_temp.take(id)->>'outcome' from s where k = 'three'), 'ready', 'the waiter taps first');
select is((select pg_temp.pay(1, id)->>'status' from s where k = 'three'), 'closed', 'the guest''s Pay closes it');
select is((select pg_temp.bill(id) from s where k = 'three'), 'paid|cash|9655|10345', 'MX$96.55 in credits, MX$103.45 outside');
select is(pg_temp.balance(1) || ' ' || pg_temp.spends(1), '0|0|0|0 2|-22000', 'the balance is spent to the cent');
select is(pg_temp.outstanding(), 22000, 'the outstanding is what the other guest holds');
select is(pg_temp.chain(), array[15000, 7000]::bigint[], 'the newest line empties further; the oldest is still full');

-- ── 4. The oldest line is repaid last ──
insert into s select 'four', pg_temp.sent(2, 1, 10000, 0);
select is((select (pg_temp.pay(2, id)->>'status') || ' ' || (pg_temp.take(id)->>'outcome') from s where k = 'four'),
  'opening paid', 'the other guest pays MX$100 with credits');
select is(pg_temp.balance(2) || ' ' || pg_temp.outstanding() || ' ' || pg_temp.chain()::text, '12000|0|0|12000 12000 {12000,0}',
  'balance and outstanding drop by MX$100; only now, with the newest line empty, is the oldest repaid');

select * from finish();
rollback;
