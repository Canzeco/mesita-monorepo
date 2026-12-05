-- MESITA-5710 (Genesis E1) — a place's named waiter codes and the code a bill
-- keeps: EF-only; one active code per place and digits; a disabled code frees
-- its digits and matches nothing; a wrong try is counted on the bill and the
-- limit locks it, after which not even the right code is stamped.
-- The concurrent orders are in place_waiter_codes_concurrent.test.sql; the
-- cap under concurrent creates in place_waiter_codes_cap_concurrent.test.sql.
-- MESITA-5897: the cap of 50 active codes is the RPC's, and waiter_code_bills
-- counts every code's bills in one read.
begin;
create extension if not exists pgtap with schema public;
select plan(45);

insert into public.places (id, slug, status, content_status, currency, name) values
  ('00000000-0000-4000-8000-000000015710', 'mesita-5710-a', 'active', 'generating', 'MXN', 'Code Place'),
  ('00000000-0000-4000-8000-000000035710', 'mesita-5710-b', 'active', 'generating', 'MXN', 'Other Place');

-- A code's keyed hash, as the Edge Function would send it.
create function pg_temp.h(p_code text) returns text language sql as $$
  select repeat(md5('code5710-' || p_code), 2); $$;
create function pg_temp.a() returns uuid language sql as $$ select '00000000-0000-4000-8000-000000015710'::uuid; $$;
create function pg_temp.b() returns uuid language sql as $$ select '00000000-0000-4000-8000-000000035710'::uuid; $$;
-- A new guest with an opened ticket at Code Place.
create function pg_temp.bill(p_n integer) returns uuid language plpgsql as $$
declare
  g uuid := ('00000000-0000-4000-8000-0000' || (8000 + p_n)::text || '5710')::uuid;
  q text := repeat(md5('qr5710-' || p_n), 2);
  o jsonb;
begin
  insert into auth.users (id) values (g);
  insert into public.consumers (id, first_name) values (g, 'Guest') on conflict do nothing;
  perform public.pay_code_set(g, q);
  o := public.pay_bill_open(q, null, pg_temp.a(), 'mxn', false, repeat('d', 64));
  return (o->>'bill_id')::uuid;
end $$;
create function pg_temp.said(p jsonb) returns text language sql as $$
  select concat_ws(' ', coalesce(p->>'outcome', p->>'code'), p->>'name', p->>'tries_left'); $$;
-- How the bill stands: the name of its code (or none) | its wrong tries.
create function pg_temp.stands(p_bill uuid) returns text language sql as $$
  select coalesce((select w.name from public.place_waiter_codes w where w.id = b.waiter_code_id), 'none')
         || '|' || b.code_tries
    from public.pay_bills b where b.id = p_bill; $$;

create temp table r (k text primary key, v jsonb);
create temp table t (k text primary key, id uuid);

-- ── EF-only ──
select ok(
  (select relrowsecurity from pg_class where oid = 'public.place_waiter_codes'::regclass)
    and not exists (select 1 from pg_policies where schemaname = 'public' and tablename = 'place_waiter_codes'),
  'place_waiter_codes has RLS on and no policy');
select ok(
  not has_table_privilege('anon', 'public.place_waiter_codes', 'SELECT')
    and not has_table_privilege('authenticated', 'public.place_waiter_codes', 'SELECT')
    and not has_table_privilege('anon', 'public.place_waiter_codes', 'INSERT, UPDATE, DELETE')
    and not has_table_privilege('authenticated', 'public.place_waiter_codes', 'INSERT, UPDATE, DELETE'),
  'anon and authenticated can neither read nor write place_waiter_codes');
select ok(
  not has_function_privilege('anon', 'public.waiter_code_save(uuid, uuid, text, text, boolean, uuid)', 'EXECUTE')
    and not has_function_privilege('authenticated', 'public.waiter_code_save(uuid, uuid, text, text, boolean, uuid)', 'EXECUTE')
    and not has_function_privilege('anon', 'public.waiter_code_check(uuid, uuid, text, integer, timestamptz)', 'EXECUTE')
    and not has_function_privilege('authenticated', 'public.waiter_code_check(uuid, uuid, text, integer, timestamptz)', 'EXECUTE'),
  'anon and authenticated can run neither waiter_code_save nor waiter_code_check');
select ok(
  has_function_privilege('service_role', 'public.waiter_code_save(uuid, uuid, text, text, boolean, uuid)', 'EXECUTE')
    and has_function_privilege('service_role', 'public.waiter_code_check(uuid, uuid, text, integer, timestamptz)', 'EXECUTE')
    and has_table_privilege('service_role', 'public.place_waiter_codes', 'SELECT'),
  'the service role can');

-- ── The owner saves codes ──
insert into r values ('ana', public.waiter_code_save(pg_temp.a(), null, '  Ana  ', pg_temp.h('1111'), null, null));
select is((select pg_temp.said(v) from r where k = 'ana'), 'created Ana', 'a code is created; its name is trimmed');
select is((select name || '|' || code_hash || '|' || (disabled_at is null) from public.place_waiter_codes
            where id = (select (v->>'id')::uuid from r where k = 'ana')),
  'Ana|' || pg_temp.h('1111') || '|true', 'the row holds the name and the hash, active');

select is(public.waiter_code_save(pg_temp.a(), null, 'Beto', pg_temp.h('1111'), null, null)->>'code', 'code_taken',
  'two active codes with the same digits at one place: refused');
insert into r values ('far', public.waiter_code_save(pg_temp.b(), null, 'Ana', pg_temp.h('1111'), null, null));
select is((select pg_temp.said(v) from r where k = 'far'), 'created Ana', 'the same digits at another place: accepted');
select throws_ok(
  format('insert into public.place_waiter_codes (place_id, name, code_hash) values (%L, ''Beto'', %L)', pg_temp.a(), pg_temp.h('1111')),
  '23505', null, 'the table itself refuses a second active code with those digits');

select is(public.waiter_code_save(pg_temp.a(), null, '   ', pg_temp.h('2222'), null, null)->>'code', 'name_required', 'an empty name is refused');
select is(public.waiter_code_save(pg_temp.a(), null, null, pg_temp.h('2222'), null, null)->>'code', 'name_required', 'no name is refused');
select is(public.waiter_code_save(pg_temp.a(), null, repeat('n', 41), pg_temp.h('2222'), null, null)->>'code', 'name_too_long', 'a name of 41 characters is refused');
select is(public.waiter_code_save(pg_temp.a(), null, 'Beto', null, null, null)->>'code', 'code_required', 'a new code needs its hash');
select is(public.waiter_code_save(pg_temp.a(), null, 'Beto', '1111', null, null)->>'code', 'code_required', 'the code itself is not a hash: refused');
select is(public.waiter_code_save('00000000-0000-4000-8000-0000000f5710', null, 'Beto', pg_temp.h('2222'), null, null)->>'code', 'gone', 'no such place');
select is(public.waiter_code_save(pg_temp.b(), (select (v->>'id')::uuid from r where k = 'ana'), 'Beto', null, null, null)->>'code', 'gone',
  'a code is saved only through its own place');
select is((select count(*)::integer from public.place_waiter_codes where place_id in (pg_temp.a(), pg_temp.b())), 2, 'the refusals wrote nothing');

select is(pg_temp.said(public.waiter_code_save(pg_temp.a(), (select (v->>'id')::uuid from r where k = 'ana'), 'Ana María', null, null, null)),
  'saved Ana María', 'a code is renamed');
select is(public.waiter_code_save(pg_temp.a(), (select (v->>'id')::uuid from r where k = 'ana'), '', null, null, null)->>'code', 'name_required',
  'a rename to nothing is refused');

-- ── A disabled code frees its digits ──
select is(public.waiter_code_save(pg_temp.a(), (select (v->>'id')::uuid from r where k = 'ana'), null, null, true, null)->>'disabled', 'true',
  'a code is disabled');
insert into r values ('beto', public.waiter_code_save(pg_temp.a(), null, 'Beto', pg_temp.h('1111'), null, null));
select is((select pg_temp.said(v) from r where k = 'beto'), 'created Beto', 'its digits are free for a new code');
select is(public.waiter_code_save(pg_temp.a(), (select (v->>'id')::uuid from r where k = 'ana'), null, null, false, null)->>'code', 'code_taken',
  're-enabling into digits an active code holds: refused');
select is(pg_temp.said(public.waiter_code_save(pg_temp.a(), (select (v->>'id')::uuid from r where k = 'ana'), null, pg_temp.h('3333'), false, null)),
  'saved Ana María', 're-enabled with new digits');
select is(public.waiter_code_save(pg_temp.a(), (select (v->>'id')::uuid from r where k = 'ana'), null, null, true, null)->>'disabled', 'true',
  'and disabled again: 3333 belongs to no active code');
insert into r values ('only_b', public.waiter_code_save(pg_temp.b(), null, 'Caro', pg_temp.h('4444'), null, null));

-- ── The waiter enters a code on a bill ──
insert into t values ('one', pg_temp.bill(1)), ('two', pg_temp.bill(2)), ('ended', pg_temp.bill(3)), ('late', pg_temp.bill(4));
select is((select array_agg(distinct pg_temp.stands(id)) from t), array['none|0'], 'a bill starts with no code and no wrong try');

select is(public.waiter_code_check((select id from t where k = 'one'), pg_temp.b(), pg_temp.h('1111'), 3)->>'code', 'forbidden', 'a bill is checked only at its own place');
select is(public.waiter_code_check('00000000-0000-4000-8000-0000000f5710', pg_temp.a(), pg_temp.h('1111'), 3)->>'code', 'gone', 'no such bill');
select is(public.waiter_code_check((select id from t where k = 'one'), pg_temp.a(), pg_temp.h('1111'), 0)->>'code', 'bad_request', 'a limit under one is refused');

select is(pg_temp.said(public.waiter_code_check((select id from t where k = 'one'), pg_temp.a(), pg_temp.h('3333'), 3)), 'wrong_code 2',
  'a disabled code does not match: a wrong try, two left');
select is(pg_temp.said(public.waiter_code_check((select id from t where k = 'one'), pg_temp.a(), pg_temp.h('4444'), 3)), 'wrong_code 1',
  'another place''s code does not match: one left');
select is(pg_temp.said(public.waiter_code_check((select id from t where k = 'one'), pg_temp.a(), pg_temp.h('1111'), 3)), 'matched Beto',
  'the right code matches and answers the waiter''s name');
select is(pg_temp.stands((select id from t where k = 'one')), 'Beto|2', 'the bill keeps that code; the match counted no try');
select is(pg_temp.said(public.waiter_code_check((select id from t where k = 'one'), pg_temp.a(), pg_temp.h('9999'), 3)), 'already Beto',
  'a bill that has a code answers already, whatever is typed');
select is(pg_temp.stands((select id from t where k = 'one')), 'Beto|2', 'and counts nothing');

-- ── The limit ──
select is(
  (select string_agg(pg_temp.said(public.waiter_code_check((select id from t where k = 'two'), pg_temp.a(), pg_temp.h('000' || n), 3)), ' · ' order by n)
     from generate_series(1, 3) n),
  'wrong_code 2 · wrong_code 1 · locked 0', 'the third wrong try answers locked');
select is(pg_temp.said(public.waiter_code_check((select id from t where k = 'two'), pg_temp.a(), pg_temp.h('1111'), 3)), 'locked 0',
  'at the limit the right code answers locked too');
select is(pg_temp.stands((select id from t where k = 'two')), 'none|3', 'a locked bill never gets a code, and counts no further try');

-- ── A bill that is over ──
select public.pay_bill_end((select id from t where k = 'ended'), 'waiter', pg_temp.a(), null);
select is(
  (public.waiter_code_check((select id from t where k = 'ended'), pg_temp.a(), pg_temp.h('0000'), 3)->>'code') || ' '
    || (public.waiter_code_check((select id from t where k = 'late'), pg_temp.a(), pg_temp.h('0000'), 3, now() + interval '11 minutes')->>'code') || ' '
    || pg_temp.stands((select id from t where k = 'ended')) || ' ' || pg_temp.stands((select id from t where k = 'late')),
  'ended ended none|0 none|0', 'an ended bill and one past its clock take no code and count no try');

-- ── Each code's bills, in one read (MESITA-5897) ──
select ok(
  not has_function_privilege('anon', 'public.waiter_code_bills(uuid, uuid[], timestamptz)', 'EXECUTE')
    and not has_function_privilege('authenticated', 'public.waiter_code_bills(uuid, uuid[], timestamptz)', 'EXECUTE')
    and has_function_privilege('service_role', 'public.waiter_code_bills(uuid, uuid[], timestamptz)', 'EXECUTE'),
  'only the service role runs waiter_code_bills');
select is(
  public.waiter_code_bills(pg_temp.a(),
    array[(select (v->>'id')::uuid from r where k = 'beto'), (select (v->>'id')::uuid from r where k = 'ana')], now() - interval '30 days'),
  jsonb_build_object((select v->>'id' from r where k = 'beto'), 1),
  'one object: Beto handled one bill; Ana, with none, is absent');
select is(
  public.waiter_code_bills(pg_temp.b(), array[(select (v->>'id')::uuid from r where k = 'beto')], now() - interval '30 days')
  || public.waiter_code_bills(pg_temp.a(), array[(select (v->>'id')::uuid from r where k = 'beto')], now() + interval '1 minute'),
  '{}'::jsonb, 'another place''s bills, and bills before the window, are not counted');

-- ── The cap: 50 active codes a place (MESITA-5897) ──
-- Other Place holds Ana and Caro, active; 48 more make 50.
select is(
  (select count(*)::integer from generate_series(1, 48) n
    where public.waiter_code_save(pg_temp.b(), null, 'W' || n, pg_temp.h('cap' || n), null, null)->>'ok' = 'true'),
  48, 'a place fills up to 50 active codes');
select is(public.waiter_code_save(pg_temp.b(), null, 'One more', pg_temp.h('cap99'), null, null)->>'code', 'too_many',
  'the 51st active code is refused');
-- Two statements: one statement's snapshot does not see the row its own call made.
insert into r values ('off', public.waiter_code_save(pg_temp.b(), null, 'Kept off', pg_temp.h('cap98'), true, null));
select is(
  pg_temp.said((select v from r where k = 'off')) || ' · '
  || (public.waiter_code_save(pg_temp.b(), (select (v->>'id')::uuid from r where k = 'off'), null, null, false, null)->>'code'),
  'created Kept off · too_many', 'a disabled code can still be made; enabling it would be the 51st: refused');
select is(
  (select count(*)::integer from public.place_waiter_codes where place_id = pg_temp.b() and disabled_at is null), 50,
  'never more than 50 active');

select * from finish();
rollback;
