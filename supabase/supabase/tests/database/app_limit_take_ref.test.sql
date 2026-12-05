-- MESITA-5896 — a limit counts each act once: limit_take(key, subject, ref)
-- takes one slot per ref inside the window, and a second take with the same
-- ref writes nothing. The guest's poll reads its hits by (key, subject, at).
-- The race of two takes with one ref is app_limits_concurrent.test.sql.

begin;

create extension if not exists pgtap with schema public;

select plan(13);

insert into public.app_limits (key, max, window_seconds) values ('test_ref_5896', 2, 3600);

create function pg_temp.take(p_ref text) returns jsonb language sql as $$
  select public.limit_take('test_ref_5896', '00000000-0000-4000-8000-000000005896', p_ref);
$$;
create function pg_temp.takes() returns integer language sql as $$
  select count(*)::integer from public.app_limit_takes where key = 'test_ref_5896';
$$;
create function pg_temp.hits() returns integer language sql as $$
  select count(*)::integer from public.app_limit_hits where key = 'test_ref_5896';
$$;

-- ━━━ Edge Functions only ━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━

select ok(
  not has_function_privilege('anon', 'public.limit_take(text, text, text)', 'EXECUTE')
    and not has_function_privilege('authenticated', 'public.limit_take(text, text, text)', 'EXECUTE')
    and has_function_privilege('service_role', 'public.limit_take(text, text, text)', 'EXECUTE'),
  'the take with a ref is service_role only'
);

-- ━━━ One act, one slot ━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━

select is(pg_temp.take('00000000-0000-4000-8000-0000000a5896') ->> 'code', 'ok', 'an act takes a slot');
select is(pg_temp.take('00000000-0000-4000-8000-0000000a5896') ->> 'code', 'again', 'the same act again takes nothing');
select is(pg_temp.takes(), 1, 'one act, one take');
select is(pg_temp.take('00000000-0000-4000-8000-0000000b5896') ->> 'code', 'ok', 'another act takes the second slot');
select is(
  array[pg_temp.take('00000000-0000-4000-8000-0000000a5896') ->> 'ok', pg_temp.take('00000000-0000-4000-8000-0000000a5896') ->> 'code'],
  array['true', 'again'],
  'with the limit used up, an act that already holds its slot is still not refused'
);
select is(pg_temp.hits(), 0, 'and logs no hit');
select is(pg_temp.take('00000000-0000-4000-8000-0000000c5896') ->> 'code', 'limit', 'a third act is refused');
select is(pg_temp.hits(), 1, 'and logged');

-- Without a ref every take is a new act, as before.
select is(
  public.limit_take('test_ref_5896', '00000000-0000-4000-8000-000000015896') ->> 'code', 'ok',
  'the two-argument take still takes');
select is(
  (select ref from public.app_limit_takes where key = 'test_ref_5896' and subject = '00000000-0000-4000-8000-000000015896'),
  null, 'with no ref');

select throws_ok(
  $$select public.limit_take('test_ref_5896', '00000000-0000-4000-8000-000000005896', 'Ana Martinez')$$, '22023', null,
  'a ref in clear is refused'
);

-- ━━━ The poll's read ━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━

select ok(
  exists (select 1 from pg_indexes
           where schemaname = 'public' and tablename = 'app_limit_hits'
             and indexname = 'app_limit_hits_subject_idx'
             and indexdef like '%(key, subject, at DESC)%'),
  'app_limit_hits has the (key, subject, at desc) index limitHitSince reads'
);

select * from finish();
rollback;
