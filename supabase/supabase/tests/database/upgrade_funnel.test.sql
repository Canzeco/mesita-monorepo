-- MESITA-6467 — the claim-gated upgrade's funnel: a flow minted for one user
-- on one place is the only flow its later steps land on (another user's or
-- another place's is refused, nothing written); claim_verified needs the
-- owner seat and an open claim; one row per flow per step; the reservation's
-- move to active writes upgrade_paid once. Service-role only.

begin;

create extension if not exists pgtap with schema public;

select plan(16);

select ok(
  not has_function_privilege('authenticated', 'public.upgrade_flow_check(uuid, uuid, uuid)', 'EXECUTE')
    and not has_function_privilege('authenticated', 'public.upgrade_funnel_step(uuid, uuid, text, uuid)', 'EXECUTE')
    and not has_function_privilege('authenticated', 'public.upgrade_claim_verified(uuid, uuid)', 'EXECUTE')
    and not has_function_privilege('anon', 'public.upgrade_funnel_step(uuid, uuid, text, uuid)', 'EXECUTE')
    and has_function_privilege('service_role', 'public.upgrade_funnel_step(uuid, uuid, text, uuid)', 'EXECUTE'),
  'only the Edge Functions write an upgrade step'
);

insert into auth.users (id, email) values
  ('64670000-0000-4000-8000-00000000a001', 'upgrade-me-6467@test.mesita'),
  ('64670000-0000-4000-8000-00000000a002', 'upgrade-them-6467@test.mesita')
on conflict (id) do nothing;
insert into public.consumers (id) values
  ('64670000-0000-4000-8000-00000000a001'),
  ('64670000-0000-4000-8000-00000000a002')
on conflict (id) do nothing;
insert into public.places (id, slug, status, content_status, currency, name) values
  ('64670000-0000-4000-8000-0000000b0001', 'mesita-6467-probe-a', 'active', 'ready', 'USD', 'Upgrade A 6467'),
  ('64670000-0000-4000-8000-0000000b0002', 'mesita-6467-probe-b', 'active', 'ready', 'USD', 'Upgrade B 6467');

-- Me: an upgrade flow on place A.
select is(
  public.funnel_step('upgrade', '64670000-0000-4000-8000-0000000f0001', '64670000-0000-4000-8000-00000000a001',
                     'upgrade_started', '64670000-0000-4000-8000-0000000b0001', null) ->> 'code',
  'written',
  'upgrade_started mints the flow for the caller on the place'
);

select is(
  public.upgrade_flow_check('64670000-0000-4000-8000-0000000f0001', '64670000-0000-4000-8000-00000000a002', '64670000-0000-4000-8000-0000000b0001'),
  'not_yours',
  'a flow minted for another user is refused'
);
select is(
  public.upgrade_flow_check('64670000-0000-4000-8000-0000000f0001', '64670000-0000-4000-8000-00000000a001', '64670000-0000-4000-8000-0000000b0002'),
  'wrong_place',
  'a flow minted for another place is refused'
);
select is(
  public.upgrade_flow_check('64670000-0000-4000-8000-0000000f0009', '64670000-0000-4000-8000-00000000a001', '64670000-0000-4000-8000-0000000b0001'),
  'unknown_flow',
  'a flow nobody minted is refused'
);

select is(
  public.upgrade_funnel_step('64670000-0000-4000-8000-0000000f0001', '64670000-0000-4000-8000-00000000a002',
                             'claim_started', '64670000-0000-4000-8000-0000000b0001') ->> 'code',
  'not_yours',
  'another user carrying my flow writes nothing'
);

select is(
  public.upgrade_funnel_step('64670000-0000-4000-8000-0000000f0001', '64670000-0000-4000-8000-00000000a001',
                             'claim_started', '64670000-0000-4000-8000-0000000b0001') ->> 'code',
  'written',
  'the claim starts on my flow'
);
select is(
  public.upgrade_funnel_step('64670000-0000-4000-8000-0000000f0001', '64670000-0000-4000-8000-00000000a001',
                             'claim_started', '64670000-0000-4000-8000-0000000b0001') ->> 'code',
  'replayed',
  'a second call of the same step writes nothing'
);

-- Not the owner yet: claim_verified writes nothing.
select is(
  public.upgrade_claim_verified('64670000-0000-4000-8000-00000000a001', '64670000-0000-4000-8000-0000000b0001') ->> 'code',
  'not_owner',
  'claim_verified needs the owner seat'
);

insert into public.place_members (place_id, consumer_id, method, role, verified_at, expires_at, revoked_at)
values ('64670000-0000-4000-8000-0000000b0001', '64670000-0000-4000-8000-00000000a001', 'phone_code', 'owner', now(), 'infinity', null);

select is(
  public.upgrade_claim_verified('64670000-0000-4000-8000-00000000a001', '64670000-0000-4000-8000-0000000b0001') ->> 'code',
  'written',
  'the verified owner''s open claim gets claim_verified'
);
select is(
  public.upgrade_claim_verified('64670000-0000-4000-8000-00000000a001', '64670000-0000-4000-8000-0000000b0001') ->> 'code',
  'no_flow',
  'a claim with no open flow writes no row'
);

select is(
  public.upgrade_funnel_step('64670000-0000-4000-8000-0000000f0001', '64670000-0000-4000-8000-00000000a001',
                             'checkout_started', '64670000-0000-4000-8000-0000000b0001') ->> 'code',
  'written',
  'checkout_started lands on the same flow'
);

-- The reservation carries the flow; its move to active writes upgrade_paid.
insert into public.premier_subscriptions (id, place_id, payer_id, tier, status, flow_id, funnel_flow_id, expires_at, livemode)
values ('64670000-0000-4000-8000-0000000c0001', '64670000-0000-4000-8000-0000000b0001', '64670000-0000-4000-8000-00000000a001',
        1, 'pending_checkout', gen_random_uuid(), '64670000-0000-4000-8000-0000000f0001', now() + interval '30 minutes', false);
update public.premier_subscriptions set status = 'active', current_period_end = now() + interval '1 year'
 where id = '64670000-0000-4000-8000-0000000c0001';
update public.premier_subscriptions set status = 'past_due' where id = '64670000-0000-4000-8000-0000000c0001';
update public.premier_subscriptions set status = 'active' where id = '64670000-0000-4000-8000-0000000c0001';

select is(
  (select count(*)::int from public.funnel_events
    where funnel = 'upgrade' and flow_id = '64670000-0000-4000-8000-0000000f0001' and step = 'upgrade_paid'),
  1,
  'the move from the reservation to active writes upgrade_paid once; a renewal back from past_due does not'
);

select is(
  (select array_agg(step order by id) from public.funnel_events
    where funnel = 'upgrade' and flow_id = '64670000-0000-4000-8000-0000000f0001'),
  array['upgrade_started', 'claim_started', 'claim_verified', 'checkout_started', 'upgrade_paid'],
  'one row per step, in order, on one flow'
);

select throws_ok(
  $$insert into public.funnel_events (funnel, flow_id, user_id, step)
    values ('upgrade', '64670000-0000-4000-8000-0000000f0002', '64670000-0000-4000-8000-00000000a001', 'add_paid')$$,
  '23514',
  null,
  'an upgrade step outside the five is refused'
);

select is(
  public.upgrade_funnel_step('64670000-0000-4000-8000-0000000f0001', '64670000-0000-4000-8000-00000000a001',
                             'upgrade_started', '64670000-0000-4000-8000-0000000b0001') ->> 'code',
  'invalid',
  'upgrade_started is minted only by funnel_step, never as a later step'
);

select * from finish();
rollback;
