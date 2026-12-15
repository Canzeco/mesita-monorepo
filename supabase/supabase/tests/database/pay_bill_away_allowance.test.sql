-- MESITA-5940 — a locked phone does not end a checkout. pay_bill_away stamps
-- a side seen and excuses its silence until now + p_seconds; pay_bill_seen
-- counts that side's silence from no earlier than the allowance's end, so a
-- waiter who locks for 20 s comes back to a live ticket and a locked side ends
-- at allowance + grace to the second. An away read never ends anything, never
-- touches an ended or paid bill, and only the service role calls it.
begin;
create extension if not exists pgtap with schema public;
select plan(16);

insert into public.places (id, slug, status, content_status, currency, name) values
  ('00000000-0000-4000-8000-000000015940', 'mesita-5940-a', 'active', 'generating', 'MXN', 'Locked Place');
update public.place_google set google_name = 'Locked Place' where place_id = '00000000-0000-4000-8000-000000015940';
insert into public.place_payment_accounts (place_id, stripe_account_id, livemode, charges_enabled)
values ('00000000-0000-4000-8000-000000015940', 'acct_test_5940', false, true);

-- A new guest and a ticket opened at now(), sent too unless p_send is false:
-- the waiter is watched only before Send (MESITA-7096).
create function pg_temp.ticket(p_n integer, p_send boolean default true) returns uuid language plpgsql as $$
declare
  g uuid := ('00000000-0000-4000-8000-0000' || lpad(p_n::text, 4, '0') || '5940')::uuid;
  pl uuid := '00000000-0000-4000-8000-000000015940';
  h text := repeat(md5('qr5940' || p_n), 2);
  o jsonb;
begin
  insert into auth.users (id) values (g);
  insert into public.consumers (id, first_name) values (g, 'Guest') on conflict do nothing;
  perform public.pay_code_set(g, h);
  o := public.pay_bill_open(h, null, pl, 'mxn', false, repeat('d', 64));
  if p_send then perform public.pay_bill_send((o->>'bill_id')::uuid, pl, 0, 50000, 0, repeat('d', 64), 15, now()); end if;
  return (o->>'bill_id')::uuid;
end $$;
create function pg_temp.away(p_bill uuid, p_side text, p_s numeric) returns jsonb language sql as $$
  select public.pay_bill_away(p_bill, p_side, 45, now() + make_interval(secs => p_s)); $$;
create function pg_temp.left_at(p_bill uuid, p_side text, p_gone integer, p_s numeric) returns text language sql as $$
  select coalesce(public.pay_bill_seen(p_bill, p_side, p_gone, now() + make_interval(secs => p_s))->>'left', 'none'); $$;

create temp table s (k text primary key, id uuid);
grant all on s to public;

-- ── The waiter locks the phone for 20 s while typing the bill ──
insert into s values ('w20', pg_temp.ticket(1, false)), ('w0', pg_temp.ticket(2, false));
select pg_temp.away((select id from s where k = 'w20'), 'waiter', 0);
select is(pg_temp.left_at((select id from s where k = 'w20'), 'guest', 15, 20), 'none', 'a waiter locked 20 s is still there');
select is(pg_temp.left_at((select id from s where k = 'w20'), 'guest', 15, 59), 'none', 'still there at 45 + 15 - 1 s');
select is(pg_temp.left_at((select id from s where k = 'w20'), 'guest', 15, 60), 'waiter', 'gone at 45 + 15 s');
-- Without the away read, the old rule: 15 s.
select is(pg_temp.left_at((select id from s where k = 'w0'), 'guest', 15, 15), 'waiter', 'a waiter quiet 15 s with no away read is gone');

-- ── The guest leaves the app ──
insert into s values ('g', pg_temp.ticket(3));
select pg_temp.away((select id from s where k = 'g'), 'guest', 0);
select is(pg_temp.left_at((select id from s where k = 'g'), 'waiter', 30, 74), 'none', 'a guest away 74 s is still there');
select is(pg_temp.left_at((select id from s where k = 'g'), 'waiter', 30, 75), 'guest', 'gone at 45 + 30 s');
-- Paying the waiter at the table: excused for the whole ticket (MESITA-7096).
insert into s values ('table', pg_temp.ticket(6));
select is(public.pay_bill_away((select id from s where k = 'table'), 'guest', 600, now())->>'ok', 'true', 'ten minutes is an allowance');
select is(pg_temp.left_at((select id from s where k = 'table'), 'waiter', 30, 595), 'none', 'a guest paying at the table is never gone before the clock');

-- ── An away read stamps seen and never moves an allowance back ──
insert into s values ('st', pg_temp.ticket(4));
select pg_temp.away((select id from s where k = 'st'), 'waiter', 10);
select pg_temp.away((select id from s where k = 'st'), 'waiter', 0);
select is((select extract(epoch from waiter_away_until - now())::integer from public.pay_bills where id = (select id from s where k = 'st')),
  55, 'an older away read keeps the later allowance');
select is((select extract(epoch from waiter_seen_at - now())::integer from public.pay_bills where id = (select id from s where k = 'st')),
  10, 'and the later seen stamp');
select is((select status from public.pay_bills where id = (select id from s where k = 'st')), 'sent', 'an away read ends nothing');

-- ── Never an ended bill, never a bad side or allowance ──
insert into s values ('end', pg_temp.ticket(5));
select public.pay_bill_end((select id from s where k = 'end'), 'waiter', '00000000-0000-4000-8000-000000015940', null, now());
select is(pg_temp.away((select id from s where k = 'end'), 'guest', 0)->>'away_until', null, 'an ended bill takes no allowance');
select is((select guest_away_until from public.pay_bills where id = (select id from s where k = 'end')), null, 'and is not written');
select is(public.pay_bill_away((select id from s where k = 'end'), 'cook', 45)->>'code', 'bad_request', 'a side that is not guest or waiter is refused');
select is(public.pay_bill_away((select id from s where k = 'end'), 'guest', 601)->>'code', 'bad_request', 'an allowance over ten minutes is refused');

-- ── Only the service role ──
select ok(has_function_privilege('service_role', 'public.pay_bill_away(uuid, text, integer, timestamptz)', 'execute')
  and not has_function_privilege('anon', 'public.pay_bill_away(uuid, text, integer, timestamptz)', 'execute')
  and not has_function_privilege('authenticated', 'public.pay_bill_away(uuid, text, integer, timestamptz)', 'execute'),
  'pay_bill_away is the service role''s alone');

select * from finish();
rollback;
