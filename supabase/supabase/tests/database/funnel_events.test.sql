-- MESITA-6390 — funnel_events: EF-only, one row per flow per step, a replay
-- writes nothing, and a flow belongs to the user it was minted for.

begin;

create extension if not exists pgtap with schema public;

select plan(9);

select ok(
  (select relrowsecurity from pg_class where oid = 'public.funnel_events'::regclass)
    and not exists (select 1 from pg_policies where schemaname = 'public' and tablename = 'funnel_events')
    and not exists (select 1 from unnest(array['anon', 'authenticated']) r,
                                  unnest(array['SELECT', 'INSERT', 'UPDATE', 'DELETE']) t
                     where has_table_privilege(r, 'public.funnel_events', t)),
  'funnel_events has RLS on, no policy, and client roles hold nothing'
);

select ok(
  not has_function_privilege('anon', 'public.funnel_step(text, uuid, uuid, text, uuid, text)', 'EXECUTE')
    and not has_function_privilege('authenticated', 'public.funnel_step(text, uuid, uuid, text, uuid, text)', 'EXECUTE'),
  'only the Edge Functions write a funnel step'
);

insert into auth.users (id, email) values
  ('6390a000-0000-4000-8000-000000000001', 'funnel-a@test.mesita'),
  ('6390a000-0000-4000-8000-000000000002', 'funnel-b@test.mesita');

select is(
  public.funnel_step('add', '6390f000-0000-4000-8000-000000000001', '6390a000-0000-4000-8000-000000000001', 'add_started', null, 'consumer') ->> 'code',
  'written',
  'a new flow starts for the user it was minted for'
);

select is(
  public.funnel_step('add', '6390f000-0000-4000-8000-000000000001', '6390a000-0000-4000-8000-000000000001', 'add_started', null, 'consumer') ->> 'code',
  'replayed',
  'a replayed step answers replayed'
);

select is(
  public.funnel_step('add', '6390f000-0000-4000-8000-000000000001', '6390a000-0000-4000-8000-000000000001', 'place_added', null, 'consumer') ->> 'code',
  'written',
  'the owner writes the next step'
);

select is(
  public.funnel_step('add', '6390f000-0000-4000-8000-000000000001', '6390a000-0000-4000-8000-000000000002', 'add_paid', null, 'consumer') ->> 'code',
  'not_yours',
  'a flow_id from another user is refused'
);

select is(
  public.funnel_step('add', '6390f000-0000-4000-8000-000000000002', '6390a000-0000-4000-8000-000000000001', 'add_paid', null, 'consumer') ->> 'code',
  'unknown_flow',
  'a later step of a flow nobody started is refused'
);

select is(
  (select count(*)::int from public.funnel_events where flow_id = '6390f000-0000-4000-8000-000000000001'),
  2,
  'one row per flow per step: the replay and the refusals wrote nothing'
);

select throws_ok(
  $$insert into public.funnel_events (funnel, flow_id, user_id, step)
    values ('add', '6390f000-0000-4000-8000-000000000003', '6390a000-0000-4000-8000-000000000001', 'made_up')$$,
  '23514',
  null,
  'an add step outside the six is refused'
);

select * from finish();
rollback;
