-- MESITA-5809 (money) — a guest is told when a bill payment completes: one
-- bill_paid row per bill, written by pay_bill_pay in the transaction that
-- pays, whichever path paid it (the guest's Pay or the waiter's Receive). It
-- names the place, what the guest paid (credits + cash + card, whole cents),
-- how much of it was credits, and the currency. A bill that ends unpaid writes
-- none.
--
-- Two paths paying one bill at the same moment, in two real sessions, are in
-- bill_paid_notification_concurrent.test.sql.

begin;

create extension if not exists pgtap with schema public;

select plan(17);

-- ── Fixtures ──
insert into public.places (id, slug, status, content_status, currency, name) values
  ('00000000-0000-4000-8000-000000015809', 'mesita-5809-bill-paid', 'active', 'generating', 'MXN', 'Bill Paid Probe');
update public.place_google set google_name = 'Bill Paid Probe' where place_id = '00000000-0000-4000-8000-000000015809';

create function pg_temp.guest(p_n integer) returns uuid language sql as $$
  select ('00000000-0000-4000-8000-0000' || lpad(p_n::text, 4, '0') || '5809')::uuid; $$;
-- A guest with MX$220 of credit at the place (MX$200 paid + MX$20 bonus).
create function pg_temp.arrives(p_n integer) returns void language plpgsql as $$
declare g uuid := pg_temp.guest(p_n);
begin
  insert into auth.users (id) values (g);
  insert into public.consumers (id, first_name) values (g, 'Guest') on conflict do nothing;
  insert into public.wallet_purchases (id, consumer_id, place_id, amount_cents, currency, status, stripe_account_id,
                                       voucher, bonus_cents, application_fee_cents, stripe_checkout_session_id)
  values (g, g, '00000000-0000-4000-8000-000000015809', 20000, 'mxn', 'open', 'acct_test_5809',
          'voucher_200', 2000, 1000, 'cs_test_5809_' || p_n);
  perform public.wallet_credit_purchase(g, 'pi_test_5809_' || p_n, now() - interval '1 minute', now() - interval '1 minute');
end $$;
-- A sent bill for the guest (a fresh QR each time).
create function pg_temp.sent(p_n integer, p_k integer, p_bill integer, p_tip integer) returns uuid language plpgsql as $$
declare h text := repeat(md5('qr5809-' || p_n || '-' || p_k), 2); o jsonb;
begin
  perform public.pay_code_set(pg_temp.guest(p_n), h);
  o := public.pay_bill_open(h, null, '00000000-0000-4000-8000-000000015809', 'mxn', false, repeat('d', 64));
  perform public.pay_bill_send((o->>'bill_id')::uuid, '00000000-0000-4000-8000-000000015809', 0, p_bill, p_tip, repeat('d', 64), 15, now());
  return (o->>'bill_id')::uuid;
end $$;
create function pg_temp.pay(p_n integer, p_bill uuid) returns jsonb language sql as $$
  select public.pay_bill_accept(p_bill, pg_temp.guest(p_n), 1, repeat(md5('tok' || p_bill::text), 2)); $$;
create function pg_temp.take(p_bill uuid) returns jsonb language sql as $$
  select public.pay_bill_receive(p_bill, '00000000-0000-4000-8000-000000015809', 1, repeat('e', 64)); $$;
create function pg_temp.waiter_ends(p_bill uuid) returns jsonb language plpgsql as $$
begin
  return public.pay_bill_end(p_bill, 'waiter', '00000000-0000-4000-8000-000000015809', null);
end $$;
-- What the guest was told about a bill: rows|amount|credit|currency|place.
create function pg_temp.told(p_bill uuid) returns text language sql as $$
  select count(*)::text || '|' || coalesce(max(n.payload ->> 'amount_cents'), '-') || '|'
         || coalesce(max(n.payload ->> 'credit_cents'), '-') || '|'
         || coalesce(max(n.payload ->> 'currency'), '-') || '|'
         || coalesce(max(n.payload ->> 'place_name'), '-')
    from public.consumer_notifications n
   where n.kind = 'bill_paid' and n.payload ->> 'key' = p_bill::text; $$;

create temp table s (k text primary key, id uuid);

-- ── The schema ──
select has_index('public', 'consumer_notifications', 'consumer_notifications_bill_paid_key',
  'one bill_paid row per bill is an index');
select ok(
  not has_function_privilege('anon', 'public.pay_bill_notify_paid(uuid)', 'EXECUTE')
  and not has_function_privilege('authenticated', 'public.pay_bill_notify_paid(uuid)', 'EXECUTE')
  and has_function_privilege('service_role', 'public.pay_bill_notify_paid(uuid)', 'EXECUTE'),
  'the writer is the service role''s only');

select pg_temp.arrives(1);

-- ── 1. Pay then Receive: MX$123.45 in credits and an MX$5 tip in cash ──
insert into s select 'one', pg_temp.sent(1, 1, 12345, 500);
select is((select pg_temp.pay(1, id)->>'status' from s where k = 'one'), 'due', 'the guest''s Pay waits for the waiter');
select is((select pg_temp.told(id) from s where k = 'one'), '0|-|-|-|-', 'an accepted bill is not paid: no row yet');
select is((select pg_temp.take(id)->>'outcome' from s where k = 'one'), 'paid', 'the waiter''s Receive pays the bill');
select is((select pg_temp.told(id) from s where k = 'one'), '1|12845|12345|MXN|Bill Paid Probe',
  'one row: MX$128.45 paid, MX$123.45 of it credits, in MXN, at the place');
select is(
  (select n.consumer_id from public.consumer_notifications n join s on n.payload ->> 'key' = s.id::text
    where s.k = 'one' and n.kind = 'bill_paid'),
  pg_temp.guest(1), 'the row is the guest''s');
select is(
  (select n.payload ->> 'bill_id' from public.consumer_notifications n join s on n.payload ->> 'key' = s.id::text
    where s.k = 'one' and n.kind = 'bill_paid'),
  (select id::text from s where k = 'one'), 'it names the bill, the visit''s ticket it opens');

select is((select pg_temp.take(id)->>'outcome' from s where k = 'one'), 'paid', 'a second Receive answers paid');
select is((select pg_temp.told(id) from s where k = 'one'), '1|12845|12345|MXN|Bill Paid Probe', 'and writes no second row');
select is(
  (select public.pay_bill_notify_paid(id) from s where k = 'one'),
  (select n.id from public.consumer_notifications n join s on n.payload ->> 'key' = s.id::text where s.k = 'one' and n.kind = 'bill_paid'),
  'the writer called again answers the row already written');

-- ── 2. Receive then Pay: the guest's Pay is the half that pays ──
insert into s select 'two', pg_temp.sent(1, 2, 5000, 0);
select is((select pg_temp.take(id)->>'outcome' from s where k = 'two'), 'ready', 'the waiter taps first');
select is((select pg_temp.pay(1, id)->>'status' from s where k = 'two'), 'closed', 'the guest''s Pay closes it');
select is((select pg_temp.told(id) from s where k = 'two'), '1|5000|5000|MXN|Bill Paid Probe',
  'one row: MX$50 paid, all of it credits');

-- ── 3. A cancelled bill writes nothing ──
insert into s select 'three', pg_temp.sent(1, 3, 3000, 0);
select is((select pg_temp.pay(1, id)->>'status' from s where k = 'three'), 'opening', 'a credits-only bill is held');
select is((select pg_temp.waiter_ends(id)->>'outcome' from s where k = 'three'), 'ended', 'the waiter cancels it');
select is((select pg_temp.told(id) || ' ' || coalesce(public.pay_bill_notify_paid(id)::text, 'null') from s where k = 'three'),
  '0|-|-|-|- null', 'no bill_paid row, and the writer refuses a bill that is not paid');

select * from finish();
rollback;
