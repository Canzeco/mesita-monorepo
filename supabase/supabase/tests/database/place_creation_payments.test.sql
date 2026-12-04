-- MESITA-5180 — paid place adds: the ledger and the IP counter are EF-only
-- (RLS on, no policy, nothing granted to anon or authenticated, the two
-- functions service-role only); the status CHECK holds the eight statuses;
-- one open row per (guest, place) and at most 3 open rows per guest, both
-- in place_create_open; place_create_ip_take refuses past the limit;
-- places.creation_payment_id exists.

begin;

create extension if not exists pgtap with schema public;

select plan(13);

insert into auth.users (id) values ('00000000-0000-4000-8000-0000000a5180');
insert into public.consumers (id) values ('00000000-0000-4000-8000-0000000a5180');

-- ━━━ EF-only ━━━
select ok(
  (select relrowsecurity from pg_class where oid = 'public.place_creation_payments'::regclass)
    and not exists (select 1 from pg_policies where schemaname = 'public' and tablename = 'place_creation_payments')
    and not has_table_privilege('anon', 'public.place_creation_payments', 'SELECT')
    and not has_table_privilege('authenticated', 'public.place_creation_payments', 'SELECT')
    and not has_table_privilege('authenticated', 'public.place_creation_payments', 'INSERT')
    and not has_table_privilege('authenticated', 'public.place_creation_payments', 'UPDATE'),
  'place_creation_payments is EF-only'
);
select ok(
  (select relrowsecurity from pg_class where oid = 'public.place_create_ip_hits'::regclass)
    and not exists (select 1 from pg_policies where schemaname = 'public' and tablename = 'place_create_ip_hits')
    and not has_table_privilege('anon', 'public.place_create_ip_hits', 'SELECT')
    and not has_table_privilege('authenticated', 'public.place_create_ip_hits', 'SELECT'),
  'place_create_ip_hits is EF-only'
);
select ok(
  not has_function_privilege('anon', 'public.place_create_open(uuid, text, text, integer, boolean, integer)', 'EXECUTE')
    and not has_function_privilege('authenticated', 'public.place_create_open(uuid, text, text, integer, boolean, integer)', 'EXECUTE')
    and not has_function_privilege('anon', 'public.place_create_ip_take(text, integer)', 'EXECUTE')
    and not has_function_privilege('authenticated', 'public.place_create_ip_take(text, integer)', 'EXECUTE')
    and has_function_privilege('service_role', 'public.place_create_open(uuid, text, text, integer, boolean, integer)', 'EXECUTE')
    and has_function_privilege('service_role', 'public.place_create_ip_take(text, integer)', 'EXECUTE'),
  'the open and the IP take are service-role only'
);

-- ━━━ The status CHECK ━━━
select throws_ok(
  $$insert into public.place_creation_payments (consumer_id, google_place_id, amount_cents, livemode, status)
    values ('00000000-0000-4000-8000-0000000a5180', 'g_bad', 100, false, 'granted')$$,
  '23514',
  null,
  'a status outside the eight is refused'
);
select lives_ok(
  $$insert into public.place_creation_payments (consumer_id, google_place_id, amount_cents, livemode, status)
    values ('00000000-0000-4000-8000-0000000a5180', 'g_exp', 100, false, 'expired')$$,
  'expired is a status'
);

-- ━━━ One open row per (guest, place) ━━━
select is(
  place_create_open('00000000-0000-4000-8000-0000000a5180', 'g1', 'One', 100, false) ->> 'outcome',
  'inserted',
  'the first start inserts an open row'
);
select is(
  place_create_open('00000000-0000-4000-8000-0000000a5180', 'g1', 'One', 500, false) ->> 'outcome',
  'reused',
  'a second start for the same place reuses it'
);
select is(
  (place_create_open('00000000-0000-4000-8000-0000000a5180', 'g1', 'One', 500, false) -> 'row' ->> 'amount_cents')::int,
  100,
  'a reused row keeps its own amount'
);
select throws_ok(
  $$insert into public.place_creation_payments (consumer_id, google_place_id, amount_cents, livemode)
    values ('00000000-0000-4000-8000-0000000a5180', 'g1', 100, false)$$,
  '23505',
  null,
  'the partial unique index refuses a second open row for one place'
);

-- ━━━ At most 3 open per guest ━━━
do $$
begin
  perform place_create_open('00000000-0000-4000-8000-0000000a5180', 'g2', null, 100, false);
  perform place_create_open('00000000-0000-4000-8000-0000000a5180', 'g3', null, 100, false);
end $$;
select is(
  place_create_open('00000000-0000-4000-8000-0000000a5180', 'g4', null, 100, false) ->> 'outcome',
  'too_many',
  'a 4th distinct open add is refused'
);
select is(
  (select count(*)::int from public.place_creation_payments
    where consumer_id = '00000000-0000-4000-8000-0000000a5180' and status = 'open'),
  3,
  'three open rows, no more'
);

-- ━━━ The IP counter ━━━
select is(
  array[(place_create_ip_take('ip_5180', 2) ->> 'ok')::boolean, (place_create_ip_take('ip_5180', 2) ->> 'ok')::boolean, (place_create_ip_take('ip_5180', 2) ->> 'ok')::boolean],
  array[true, true, false],
  'the start past the hour''s limit is refused'
);

-- ━━━ The place a payment made ━━━
select has_column('public', 'places', 'creation_payment_id', 'places.creation_payment_id exists');

select * from finish();
rollback;
