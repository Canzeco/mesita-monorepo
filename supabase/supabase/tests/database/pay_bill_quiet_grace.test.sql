-- MESITA-5823 — a checkout survives a short drop and ends soon after a real
-- one. pay_bill_seen stamps a side every 5 s at most (a 5 s heartbeat stamps
-- on every beat); a side quiet for its whole grace (30 s guest, 15 s waiter by
-- default, passed in as p_gone_seconds) is gone, one second less is not; one
-- missed heartbeat ends nothing; a bill charging or paid is never ended by a
-- quiet side; the function keeps its name, arguments and grants.
begin;
create extension if not exists pgtap with schema public;
select plan(17);

insert into public.places (id, slug, status, content_status, currency, name) values
  ('00000000-0000-4000-8000-000000015823', 'mesita-5823-a', 'active', 'generating', 'MXN', 'Quiet Place');
update public.place_google set google_name = 'Quiet Place' where place_id = '00000000-0000-4000-8000-000000015823';
insert into public.place_payment_accounts (place_id, stripe_account_id, livemode, charges_enabled)
values ('00000000-0000-4000-8000-000000015823', 'acct_test_5823', false, true);

-- A new guest with MX$220 of credit (or none) and a ticket opened and sent at
-- now(): its silence on either side counts from now().
create function pg_temp.ticket(p_n integer, p_credit boolean, p_bill integer default 50000, p_tip integer default 0, p_send boolean default true)
returns uuid language plpgsql as $$
declare
  g uuid := ('00000000-0000-4000-8000-0000' || lpad(p_n::text, 4, '0') || '5823')::uuid;
  pl uuid := '00000000-0000-4000-8000-000000015823';
  h text := repeat(md5('qr5823' || p_n), 2);
  o jsonb;
begin
  insert into auth.users (id) values (g);
  insert into public.consumers (id, first_name) values (g, 'Guest') on conflict do nothing;
  if p_credit then
    insert into public.wallet_purchases (id, consumer_id, place_id, amount_cents, currency, status, stripe_account_id,
                                         voucher, bonus_cents, application_fee_cents, stripe_checkout_session_id)
    values (g, g, pl, 20000, 'mxn', 'open', 'acct_test_5823', 'voucher_200', 2000, 1000, 'cs_test_5823_' || p_n);
    perform public.wallet_credit_purchase(g, 'pi_test_5823_' || p_n, now() - interval '1 minute', now() - interval '1 minute');
  end if;
  perform public.pay_code_set(g, h);
  o := public.pay_bill_open(h, null, pl, 'mxn', false, repeat('d', 64));
  if p_send then perform public.pay_bill_send((o->>'bill_id')::uuid, pl, 0, p_bill, p_tip, repeat('d', 64), 15, now()); end if;
  return (o->>'bill_id')::uuid;
end $$;
-- One read by `p_side` at now() + p_s seconds, judging the other side on `p_gone`.
create function pg_temp.seen(p_bill uuid, p_side text, p_gone integer, p_s numeric) returns jsonb language sql as $$
  select public.pay_bill_seen(p_bill, p_side, p_gone, now() + make_interval(secs => p_s)); $$;
create function pg_temp.left_at(p_bill uuid, p_side text, p_gone integer, p_s numeric) returns text language sql as $$
  select coalesce(pg_temp.seen(p_bill, p_side, p_gone, p_s)->>'left', 'none'); $$;
create function pg_temp.guest_stamp(p_bill uuid) returns numeric language sql as $$
  select extract(epoch from guest_seen_at - now()) from public.pay_bills where id = p_bill; $$;

create temp table s (k text primary key, id uuid);
grant all on s to public;

-- ── The guest: 30 s (the waiter's read judges the guest) ──
insert into s values ('g29', pg_temp.ticket(1, false)), ('g30', pg_temp.ticket(2, false));
select is(pg_temp.left_at((select id from s where k = 'g29'), 'waiter', 30, 29), 'none', 'a guest quiet 29 s is still there');
select is(pg_temp.left_at((select id from s where k = 'g30'), 'waiter', 30, 30), 'guest', 'a guest quiet 30 s is gone');

-- ── The waiter: 15 s while typing the bill (the guest's read judges the waiter) ──
insert into s values ('w14', pg_temp.ticket(3, false, p_send => false)), ('w15', pg_temp.ticket(4, false, p_send => false));
select is(pg_temp.left_at((select id from s where k = 'w14'), 'guest', 15, 14), 'none', 'a waiter quiet 14 s is still there');
select is(pg_temp.left_at((select id from s where k = 'w15'), 'guest', 15, 15), 'waiter', 'a waiter quiet 15 s is gone');
-- From Send on the waiter may put the phone away, the guest's "I paid" included (MESITA-7096).
insert into s values ('ws', pg_temp.ticket(9, false)), ('wp', pg_temp.ticket(10, false));
select public.pay_bill_accept((select id from s where k = 'wp'), (select consumer_id from public.pay_bills where id = (select id from s where k = 'wp')), 1, repeat('a', 62) || '10');
select is(pg_temp.left_at((select id from s where k = 'ws'), 'guest', 15, 300) || ' ' || pg_temp.left_at((select id from s where k = 'wp'), 'guest', 15, 300),
  'none none', 'a waiter quiet five minutes after Send ends nothing');

-- ── The stamp: every 5 s, a heartbeat on the dot stamps ──
insert into s values ('st', pg_temp.ticket(5, false));
select pg_temp.seen((select id from s where k = 'st'), 'guest', 15, 5);
select is(pg_temp.guest_stamp((select id from s where k = 'st')), 5::numeric, 'a guest read stamps the guest');
select pg_temp.seen((select id from s where k = 'st'), 'guest', 15, 7);
select is(pg_temp.guest_stamp((select id from s where k = 'st')), 5::numeric, 'a read 2 s later does not');
select pg_temp.seen((select id from s where k = 'st'), 'guest', 15, 10);
select is(pg_temp.guest_stamp((select id from s where k = 'st')), 10::numeric, 'the next heartbeat, 5 s after the stamp, does');

-- ── One missed heartbeat (5 s offline) ends nothing, on either side ──
-- The guest reads every 5 s and misses the beat at 15 s; the waiter reads
-- every 5 s and judges the guest on 15 (the floor, the shortest grace).
insert into s values ('hb', pg_temp.ticket(6, false));
select pg_temp.seen((select id from s where k = 'hb'), 'guest', 15, 5);
select pg_temp.seen((select id from s where k = 'hb'), 'guest', 15, 10);
select is(pg_temp.left_at((select id from s where k = 'hb'), 'waiter', 15, 15), 'none', 'the guest''s beat at 15 s is missed: still there');
select is(pg_temp.left_at((select id from s where k = 'hb'), 'waiter', 15, 19), 'none', 'still there 9 s after the last stamp');
select is(pg_temp.left_at((select id from s where k = 'hb'), 'guest', 15, 20), 'none', 'the guest is back at 20 s, the waiter read at 15');
select is(pg_temp.left_at((select id from s where k = 'hb'), 'waiter', 15, 24), 'none', 'and the ticket stands');
select is((select status from public.pay_bills where id = (select id from s where k = 'hb')), 'sent', 'nothing was ended');

-- ── A bill charging or paid is never ended by a quiet side ──
insert into s values ('ch', pg_temp.ticket(7, true, 10000, 500));
select public.pay_bill_accept((select id from s where k = 'ch'), (select consumer_id from public.pay_bills where id = (select id from s where k = 'ch')), 1, repeat('a', 62) || '07');
update public.pay_bills set charging_at = now() where id = (select id from s where k = 'ch');
select is(pg_temp.left_at((select id from s where k = 'ch'), 'guest', 15, 300), 'none', 'a payment going through: a waiter quiet 5 minutes is not gone');
select is((select status from public.pay_bills where id = (select id from s where k = 'ch')), 'accepted', 'and the bill is untouched');

insert into s values ('pd', pg_temp.ticket(8, true, 10000));
select public.pay_bill_accept((select id from s where k = 'pd'), (select consumer_id from public.pay_bills where id = (select id from s where k = 'pd')), 1, repeat('a', 62) || '08');
select public.pay_bill_receive((select id from s where k = 'pd'), '00000000-0000-4000-8000-000000015823', 1, repeat('d', 64));
select is(
  pg_temp.left_at((select id from s where k = 'pd'), 'guest', 15, 300) || ' ' || pg_temp.left_at((select id from s where k = 'pd'), 'waiter', 30, 300)
  || ' ' || (select status from public.pay_bills where id = (select id from s where k = 'pd')),
  'none none paid', 'a paid bill: no quiet side is ever gone');

-- ── Additive: same name, same arguments, still only the service role ──
select ok(has_function_privilege('service_role', 'public.pay_bill_seen(uuid, text, integer, timestamptz)', 'execute')
  and not has_function_privilege('anon', 'public.pay_bill_seen(uuid, text, integer, timestamptz)', 'execute')
  and not has_function_privilege('authenticated', 'public.pay_bill_seen(uuid, text, integer, timestamptz)', 'execute'),
  'pay_bill_seen keeps its signature and only the service role calls it');

select * from finish();
rollback;
