-- MESITA-5762 — a guest cannot start more Pay Bill checkouts in an hour than
-- the limit allows (pay_bill_checkouts_per_guest_hour, MESITA-5708). With the
-- number at 2: the third new checkout is refused checkout_limit, writes no
-- bill and holds no credit, and the refusal is logged; re-opening a live bill
-- takes no slot; an hour later a checkout opens again; a limit that is off
-- counts nothing. The race for the last slot is in
-- pay_bill_checkout_limit_concurrent.test.sql.
begin;
create extension if not exists pgtap with schema public;
select plan(16);

insert into public.places (id, slug, status, content_status, currency, name) values
  ('00000000-0000-4000-8000-000000015762', 'mesita-5762-a', 'active', 'generating', 'MXN', 'Limit Place'),
  ('00000000-0000-4000-8000-000000025762', 'mesita-5762-b', 'active', 'generating', 'MXN', 'Other Limit Place');
insert into auth.users (id) values ('00000000-0000-4000-8000-0000000a5762'), ('00000000-0000-4000-8000-0000000b5762');
insert into public.consumers (id, first_name) values
  ('00000000-0000-4000-8000-0000000a5762', 'Guest'), ('00000000-0000-4000-8000-0000000b5762', 'Other')
on conflict do nothing;
select public.pay_code_set('00000000-0000-4000-8000-0000000a5762', repeat(md5('qr5762a'), 2));
select public.pay_code_set('00000000-0000-4000-8000-0000000b5762', repeat(md5('qr5762b'), 2));

update public.app_limits set max = 2, window_seconds = 3600, enabled = true where key = 'pay_bill_checkouts_per_guest_hour';

-- The waiter scans guest A's QR at a place (each open in its own statement:
-- a query cannot see rows its own function call inserts).
create function pg_temp.open(p_place uuid) returns jsonb language sql as $$
  select public.pay_bill_open(repeat(md5('qr5762a'), 2), null, p_place, 'mxn', false, repeat('d', 64)); $$;
create function pg_temp.bills() returns integer language sql as $$
  select count(*)::integer from public.pay_bills where consumer_id = '00000000-0000-4000-8000-0000000a5762'; $$;
create function pg_temp.takes() returns integer language sql as $$
  select count(*)::integer from public.app_limit_takes
   where key = 'pay_bill_checkouts_per_guest_hour' and subject = '00000000-0000-4000-8000-0000000a5762'; $$;
create function pg_temp.hits() returns integer language sql as $$
  select count(*)::integer from public.app_limit_hits
   where key = 'pay_bill_checkouts_per_guest_hour' and subject = '00000000-0000-4000-8000-0000000a5762'; $$;
create function pg_temp.end_bill(p_bill uuid, p_place uuid) returns jsonb language sql as $$
  select public.pay_bill_end(p_bill, 'waiter', p_place, null); $$;

create temp table r (k text primary key, v jsonb);

-- ── The first checkout takes a slot; re-opening it takes none ──
insert into r select 'one', pg_temp.open('00000000-0000-4000-8000-000000015762');
select is((select v->>'outcome' from r where k = 'one'), 'opened', 'the first checkout opens');
select is(pg_temp.takes(), 1, 'and takes one slot');
insert into r select 'again', pg_temp.open('00000000-0000-4000-8000-000000015762');
select is((select v->>'outcome' || ':' || (v->>'bill_id') from r where k = 'again'),
  'reused:' || (select v->>'bill_id' from r where k = 'one'), 'a rescan of the live bill answers the same bill');
select is(pg_temp.takes(), 1, 're-opening a live bill takes no slot');

-- ── The second, at another place, takes the last ──
insert into r select 'two', pg_temp.open('00000000-0000-4000-8000-000000025762');
select is((select v->>'outcome' from r where k = 'two'), 'opened', 'a second checkout opens');
select is(pg_temp.takes(), 2, 'and takes the second slot');

-- ── The third is refused and writes nothing ──
select pg_temp.end_bill((select (v->>'bill_id')::uuid from r where k = 'one'), '00000000-0000-4000-8000-000000015762');
insert into r select 'three', pg_temp.open('00000000-0000-4000-8000-000000015762');
select is((select array[v->>'ok', v->>'code'] from r where k = 'three'), array['false', 'checkout_limit'],
  'a third checkout inside the hour is refused checkout_limit');
select ok((select (v->>'retry_at')::timestamptz > now() from r where k = 'three'), 'and says when a slot frees');
select is(pg_temp.bills(), 2, 'no bill row is written');
select is((select count(*)::integer from public.wallet_payments where consumer_id = '00000000-0000-4000-8000-0000000a5762'), 0,
  'and no credit is held');
select is(pg_temp.hits(), 1, 'the refusal is logged in app_limit_hits');

-- "Send again" on an ended bill is a new checkout too.
insert into r select 'send_again', public.pay_bill_open(null, (select (v->>'bill_id')::uuid from r where k = 'one'),
  '00000000-0000-4000-8000-000000015762', 'mxn', false, repeat('d', 64));
select is((select v->>'code' from r where k = 'send_again'), 'checkout_limit', 'Send again past the limit is refused the same way');

-- Another guest has their own count.
select is((public.pay_bill_open(repeat(md5('qr5762b'), 2), null, '00000000-0000-4000-8000-000000015762', 'mxn', false, repeat('d', 64))->>'outcome'),
  'opened', 'another guest still opens');

-- ── An hour later a new checkout opens ──
update public.app_limit_takes set at = at - interval '61 minutes'
 where key = 'pay_bill_checkouts_per_guest_hour' and subject = '00000000-0000-4000-8000-0000000a5762';
insert into r select 'later', pg_temp.open('00000000-0000-4000-8000-000000015762');
select is((select v->>'outcome' from r where k = 'later'), 'opened', 'an hour later a new checkout opens');
select is(pg_temp.bills(), 3, 'with its bill');

-- ── A limit that is off counts nothing ──
update public.app_limits set enabled = false where key = 'pay_bill_checkouts_per_guest_hour';
select pg_temp.end_bill((select (v->>'bill_id')::uuid from r where k = 'later'), '00000000-0000-4000-8000-000000015762');
select pg_temp.end_bill((select (v->>'bill_id')::uuid from r where k = 'two'), '00000000-0000-4000-8000-000000025762');
insert into r select 'off1', pg_temp.open('00000000-0000-4000-8000-000000015762');
insert into r select 'off2', pg_temp.open('00000000-0000-4000-8000-000000025762');
select is((select array_agg(v->>'outcome' order by k) from r where k in ('off1', 'off2')), array['opened', 'opened'],
  'with the limit off, checkouts open past the number');

select * from finish();
rollback;
