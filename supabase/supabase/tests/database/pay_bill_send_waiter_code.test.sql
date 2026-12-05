-- MESITA-5949 — pay_bill_send checks the waiter's code itself: with the flag
-- waiter_codes on, a direct call with no code of the bill's place on the bill
-- is refused code_needed and the bill is not sent; with the code it sends.
-- Flag off, or the flag stored as anything but the boolean true, it sends as
-- before. The concurrent order (the code matched in flight while Send waits)
-- is in pay_bill_send_waiter_code_concurrent.test.sql.
begin;
create extension if not exists pgtap with schema public;
select plan(19);

insert into public.places (id, slug, status, content_status, currency, name) values
  ('00000000-0000-4000-8000-000000015949', 'mesita-5949-a', 'active', 'generating', 'MXN', 'Send Codes'),
  ('00000000-0000-4000-8000-000000025949', 'mesita-5949-b', 'active', 'generating', 'MXN', 'Send No Codes'),
  ('00000000-0000-4000-8000-000000035949', 'mesita-5949-c', 'active', 'generating', 'MXN', 'Send Elsewhere');

create function pg_temp.a() returns uuid language sql as $$ select '00000000-0000-4000-8000-000000015949'::uuid; $$;
create function pg_temp.b() returns uuid language sql as $$ select '00000000-0000-4000-8000-000000025949'::uuid; $$;
create function pg_temp.c() returns uuid language sql as $$ select '00000000-0000-4000-8000-000000035949'::uuid; $$;
create function pg_temp.h(p_code text) returns text language sql as $$
  select repeat(md5('code5949-' || p_code), 2); $$;
-- A new guest with an opened ticket at a place.
create function pg_temp.bill(p_n integer, p_place uuid) returns uuid language plpgsql as $$
declare
  g uuid := ('00000000-0000-4000-8000-0000' || (8000 + p_n)::text || '5949')::uuid;
  q text := repeat(md5('qr5949-' || p_n), 2);
  o jsonb;
begin
  insert into auth.users (id) values (g);
  insert into public.consumers (id, first_name) values (g, 'Guest') on conflict do nothing;
  perform public.pay_code_set(g, q);
  o := public.pay_bill_open(q, null, p_place, 'mxn', false, repeat('d', 64));
  return (o->>'bill_id')::uuid;
end $$;
-- The waiter's Send, called directly as the service role would.
create function pg_temp.send(p_bill uuid, p_place uuid, p_version integer default 0, p_cents integer default 50000)
returns jsonb language sql as $$
  select public.pay_bill_send(p_bill, p_place, p_version, p_cents, 500, repeat('d', 64)); $$;
create function pg_temp.said(p jsonb) returns text language sql as $$
  select concat_ws(' ', coalesce(p->>'outcome', p->>'code'), p->>'code_step', p->>'version'); $$;
-- How the bill stands: status|version|whether it holds a quote.
create function pg_temp.stands(p_bill uuid) returns text language sql as $$
  select concat_ws('|', status, version, (quote is not null)::text) from public.pay_bills where id = p_bill; $$;
create function pg_temp.flag(p_value jsonb) returns void language sql as $$
  update public.app_config
     set feature_flags = case when p_value is null then coalesce(feature_flags, '{}'::jsonb) - 'waiter_codes'
                              else coalesce(feature_flags, '{}'::jsonb) || jsonb_build_object('waiter_codes', p_value) end
   where id = 1; $$;

create temp table t (k text primary key, id uuid);
create temp table r (k text primary key, v jsonb);

select ok(exists (select 1 from public.app_config where id = 1), 'the flags row exists');
select ok(
  not has_function_privilege('anon', 'internal.waiter_codes_on()', 'EXECUTE')
    and not has_function_privilege('authenticated', 'internal.waiter_codes_on()', 'EXECUTE'),
  'anon and authenticated cannot run internal.waiter_codes_on');

insert into r values ('ana', public.waiter_code_save(pg_temp.a(), null, 'Ana', pg_temp.h('1111'), null, null));
insert into r values ('far', public.waiter_code_save(pg_temp.c(), null, 'Far', pg_temp.h('2222'), null, null));

-- ── Flag off: as before ──
select pg_temp.flag(null);
insert into t values ('off', pg_temp.bill(1, pg_temp.a()));
select is(pg_temp.said(pg_temp.send((select id from t where k = 'off'), pg_temp.a())), 'sent 1',
  'flag off: a bill with no code is sent');

-- ── Flag on: no code, no send ──
select pg_temp.flag('true'::jsonb);
select ok(internal.waiter_codes_on(), 'the boolean true reads as on');
insert into t values ('none', pg_temp.bill(2, pg_temp.a())), ('nocodes', pg_temp.bill(3, pg_temp.b())),
                     ('coded', pg_temp.bill(4, pg_temp.a())), ('dropped', pg_temp.bill(5, pg_temp.a())),
                     ('foreign', pg_temp.bill(6, pg_temp.a())), ('before', pg_temp.bill(7, pg_temp.a()));

select is(pg_temp.said(pg_temp.send((select id from t where k = 'none'), pg_temp.a())), 'code_needed needed',
  'flag on, a direct call with no code on the bill: refused code_needed');
select is(pg_temp.stands((select id from t where k = 'none')), 'open|0|false', 'and the bill is not sent: no version, no quote');
select is(pg_temp.said(pg_temp.send((select id from t where k = 'nocodes'), pg_temp.b())), 'code_needed no_codes',
  'a place with no active code: refused, code_step no_codes');
select is(pg_temp.stands((select id from t where k = 'nocodes')), 'open|0|false', 'and that bill is not sent either');
select is(pg_temp.said(pg_temp.send((select id from t where k = 'none'), pg_temp.c())), 'forbidden',
  'another place''s call is still refused forbidden first');

-- ── With the code it sends ──
select is(public.waiter_code_check((select id from t where k = 'coded'), pg_temp.a(), pg_temp.h('1111'), 3)->>'outcome', 'matched',
  'the waiter''s code matches on the bill');
select is(pg_temp.said(pg_temp.send((select id from t where k = 'coded'), pg_temp.a())), 'sent 1', 'then the bill is sent');
select is(pg_temp.said(pg_temp.send((select id from t where k = 'coded'), pg_temp.a(), 1, 60000)), 'sent 2', 'and an edit is sent');
select is((select status || '|' || version || '|' || bill_cents from public.pay_bills where id = (select id from t where k = 'coded')),
  'sent|2|60000', 'the bill holds the edit');

-- ── A code disabled after it matched still holds the bill ──
select public.waiter_code_check((select id from t where k = 'dropped'), pg_temp.a(), pg_temp.h('1111'), 3);
select public.waiter_code_save(pg_temp.a(), (select (v->>'id')::uuid from r where k = 'ana'), null, null, true, null);
select is(pg_temp.said(pg_temp.send((select id from t where k = 'dropped'), pg_temp.a())), 'sent 1',
  'a code the owner disabled after it matched: the bill is sent');

-- ── Only a code of the bill's own place counts ──
update public.pay_bills set waiter_code_id = (select (v->>'id')::uuid from r where k = 'far')
 where id = (select id from t where k = 'foreign');
select is(pg_temp.said(pg_temp.send((select id from t where k = 'foreign'), pg_temp.a())), 'code_needed no_codes',
  'a bill holding another place''s code is refused (Ana is disabled now, so no_codes)');

-- ── Sent before the flag went on: a replay is refused too ──
select pg_temp.flag(null);
select pg_temp.send((select id from t where k = 'before'), pg_temp.a());
select pg_temp.flag('true'::jsonb);
select is(pg_temp.said(pg_temp.send((select id from t where k = 'before'), pg_temp.a())), 'code_needed no_codes',
  'flag on: the replay of a send made with no code is refused, never answered replayed');

-- ── Anything but the boolean true reads as off ──
select pg_temp.flag('"true"'::jsonb);
select ok(not internal.waiter_codes_on(), 'the string "true" reads as off');
select is(pg_temp.said(pg_temp.send((select id from t where k = 'none'), pg_temp.a())), 'sent 1',
  'and a bill with no code is sent, as the Edge Function''s reader would let it');
select pg_temp.flag(null);
select ok(not internal.waiter_codes_on(), 'no key reads as off');

select * from finish();
rollback;
