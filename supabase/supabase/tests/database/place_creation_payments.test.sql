-- MESITA-5180 — paid place adds: the ledger and the IP counter are EF-only
-- (RLS on, no policy, nothing granted to anon or authenticated, the two
-- functions service-role only); the status CHECK holds the eight statuses;
-- one open row per (guest, place) and at most 3 open rows per guest, both
-- in place_create_open; place_create_ip_take refuses past the limit;
-- places.creation_payment_id exists.
--
-- MESITA-5681 — the Premier plan bought with the place: plan_tier is 0, 1 or
-- 2; the place's part and the plan's part add up to amount_cents, to the
-- cent; a row with no plan carries no plan money and a plan carries both
-- parts; place_create_open is one function (no overload), opens a place-only
-- row when called the old way and stores tier and both amounts when given
-- them; a second start for the same place reuses the open row whatever plan
-- it asks for (the race two tabs run, decided by the partial unique index).

begin;

create extension if not exists pgtap with schema public;

select plan(27);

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
  not has_function_privilege('anon', 'public.place_create_open(uuid, text, text, integer, boolean, integer, smallint, integer, integer, text, integer, integer, text, boolean)', 'EXECUTE')
    and not has_function_privilege('authenticated', 'public.place_create_open(uuid, text, text, integer, boolean, integer, smallint, integer, integer, text, integer, integer, text, boolean)', 'EXECUTE')
    and not has_function_privilege('anon', 'public.place_create_ip_take(text, integer)', 'EXECUTE')
    and not has_function_privilege('authenticated', 'public.place_create_ip_take(text, integer)', 'EXECUTE')
    and has_function_privilege('service_role', 'public.place_create_open(uuid, text, text, integer, boolean, integer, smallint, integer, integer, text, integer, integer, text, boolean)', 'EXECUTE')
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

-- ━━━ The plan bought with the place (MESITA-5681) ━━━
select is(
  (select count(*)::int from pg_proc where pronamespace = 'public'::regnamespace and proname = 'place_create_open'),
  1,
  'place_create_open is one function, no overload'
);
select ok(
  (select prosecdef and proconfig @> array['search_path=pg_catalog, public, pg_temp']
     from pg_proc where oid = 'public.place_create_open(uuid, text, text, integer, boolean, integer, smallint, integer, integer, text, integer, integer, text, boolean)'::regprocedure),
  'place_create_open is security definer with a pinned search_path'
);
select is(
  (select array[plan_tier::int, plan_amount_cents, place_amount_cents] from public.place_creation_payments
    where consumer_id = '00000000-0000-4000-8000-0000000a5180' and google_place_id = 'g_exp'),
  array[0, 0, null]::int[],
  'a row written without the split reads as place only: tier 0, no plan money'
);
select is(
  (select array[plan_tier::int, amount_cents, place_amount_cents, plan_amount_cents] from public.place_creation_payments
    where consumer_id = '00000000-0000-4000-8000-0000000a5180' and google_place_id = 'g1' and status = 'open'),
  array[0, 100, 100, 0],
  'the old call opens a place-only row whose place part is the total'
);

-- A second guest, so the 3-open rule above does not get in the way.
insert into auth.users (id) values ('00000000-0000-4000-8000-0000000b5681');
insert into public.consumers (id) values ('00000000-0000-4000-8000-0000000b5681');

select is(
  (select array[(r -> 'row' ->> 'plan_tier')::int, (r -> 'row' ->> 'amount_cents')::int,
                (r -> 'row' ->> 'place_amount_cents')::int, (r -> 'row' ->> 'plan_amount_cents')::int]
     from place_create_open(
       p_consumer_id := '00000000-0000-4000-8000-0000000b5681', p_google_place_id := 'p_pro', p_name := 'Pro',
       p_amount_cents := 10900, p_livemode := false, p_max_open := 3,
       p_plan_tier := 1::smallint, p_place_amount_cents := 1000, p_plan_amount_cents := 9900) r),
  array[1, 10900, 1000, 9900],
  'a start with Pro stores the tier and both amounts'
);
select is(
  (select array[(r -> 'row' ->> 'plan_tier')::int, (r -> 'row' ->> 'amount_cents')::int,
                (r -> 'row' ->> 'place_amount_cents')::int, (r -> 'row' ->> 'plan_amount_cents')::int]
     from place_create_open('00000000-0000-4000-8000-0000000b5681', 'p_max', 'Max', 100900, false, 3,
                            2::smallint, 1000, 99900) r),
  array[2, 100900, 1000, 99900],
  'a start with Max stores the tier and both amounts (a total above the old US$100 ceiling)'
);
-- The race: two starts for one place, different plans. The partial unique
-- index lets one row in; the other start gets that row, plan and amounts.
select is(
  (select array[r ->> 'outcome', r -> 'row' ->> 'plan_tier', r -> 'row' ->> 'amount_cents']
     from place_create_open('00000000-0000-4000-8000-0000000b5681', 'p_pro', 'Pro', 100900, false, 3,
                            2::smallint, 1000, 99900) r),
  array['reused', '1', '10900'],
  'a second start for the same place reuses the open row and keeps its plan and amounts'
);
select is(
  (select count(*)::int from public.place_creation_payments
    where consumer_id = '00000000-0000-4000-8000-0000000b5681' and google_place_id = 'p_pro'),
  1,
  'one row for that place, not two'
);

-- ━━━ The money rule: the parts are the total ━━━
select throws_ok(
  $$select place_create_open('00000000-0000-4000-8000-0000000b5681', 'p_off', null, 10900, false, 3,
                             1::smallint, 1000, 9800)$$,
  '23514',
  null,
  'parts that add up to less than the total are refused'
);
select throws_ok(
  $$insert into public.place_creation_payments
      (consumer_id, google_place_id, amount_cents, livemode, status, plan_tier, place_amount_cents, plan_amount_cents)
    values ('00000000-0000-4000-8000-0000000b5681', 'p_off2', 1000, false, 'expired', 0, 900, 0)$$,
  '23514',
  null,
  'a place part that is not the total of a place-only row is refused'
);
select throws_ok(
  $$select place_create_open('00000000-0000-4000-8000-0000000b5681', 'p_tier', null, 10900, false, 3,
                             3::smallint, 1000, 9900)$$,
  '23514',
  null,
  'a tier outside 0, 1, 2 is refused'
);
select throws_ok(
  $$select place_create_open('00000000-0000-4000-8000-0000000b5681', 'p_nosplit', null, 10900, false, 3,
                             1::smallint)$$,
  '23514',
  null,
  'a plan without its two amounts is refused'
);
select throws_ok(
  $$select place_create_open('00000000-0000-4000-8000-0000000b5681', 'p_free', null, 1000, false, 3,
                             0::smallint, 100, 900)$$,
  '23514',
  null,
  'plan money on a row with no plan is refused'
);
select is(
  (select count(*)::int from public.place_creation_payments
    where consumer_id = '00000000-0000-4000-8000-0000000b5681'),
  2,
  'no refused start left a row behind'
);

-- ━━━ The place a payment made ━━━
select has_column('public', 'places', 'creation_payment_id', 'places.creation_payment_id exists');

select * from finish();
rollback;
