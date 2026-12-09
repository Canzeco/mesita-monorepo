-- MESITA-6479 — a guest's Premier ended with no take-over: the place's owner
-- is offered it once (premier_take_over_notice). No row when a take-over is
-- scheduled, the place is unclaimed, or the owner paid it; the same row again
-- writes nothing. Money rule (MVP).

begin;

create extension if not exists pgtap with schema public;

select plan(12);

insert into auth.users (id) values
  ('00000000-0000-4000-8000-0000006479a1'),
  ('00000000-0000-4000-8000-0000006479a2');
insert into public.consumers (id, first_name) values
  ('00000000-0000-4000-8000-0000006479a1', 'Payer'),
  ('00000000-0000-4000-8000-0000006479a2', 'Owner');

-- p0: claimed, the guest's year ends with no take-over.
-- p1: claimed, the owner's take-over is scheduled.
-- p2: unclaimed.
-- p3: claimed by the payer.
insert into public.places (id, slug, status, content_status, currency, name) values
  ('00000000-0000-4000-8000-000000647900', 'mesita-647900-probe', 'active', 'ready', 'USD', 'Take Over'),
  ('00000000-0000-4000-8000-000000647901', 'mesita-647901-probe', 'active', 'ready', 'USD', 'Scheduled'),
  ('00000000-0000-4000-8000-000000647902', 'mesita-647902-probe', 'active', 'ready', 'USD', 'Unclaimed'),
  ('00000000-0000-4000-8000-000000647903', 'mesita-647903-probe', 'active', 'ready', 'USD', 'Owner Paid');

insert into public.place_members (place_id, consumer_id, method, role, verified_at, expires_at, revoked_at) values
  ('00000000-0000-4000-8000-000000647900', '00000000-0000-4000-8000-0000006479a2', 'phone_code', 'owner', now(), 'infinity', null),
  ('00000000-0000-4000-8000-000000647901', '00000000-0000-4000-8000-0000006479a2', 'phone_code', 'owner', now(), 'infinity', null),
  ('00000000-0000-4000-8000-000000647903', '00000000-0000-4000-8000-0000006479a1', 'phone_code', 'owner', now(), 'infinity', null);

insert into public.premier_subscriptions (id, place_id, payer_id, tier, status, stripe_subscription_id, current_period_end, cancel_at_period_end) values
  ('00000000-0000-4000-8000-0000006479b0', '00000000-0000-4000-8000-000000647900', '00000000-0000-4000-8000-0000006479a1', 1, 'active', 'sub_6479_a', now() + interval '1 day', true),
  ('00000000-0000-4000-8000-0000006479b1', '00000000-0000-4000-8000-000000647901', '00000000-0000-4000-8000-0000006479a1', 1, 'active', 'sub_6479_b', now() + interval '1 day', true),
  ('00000000-0000-4000-8000-0000006479c1', '00000000-0000-4000-8000-000000647901', '00000000-0000-4000-8000-0000006479a2', 2, 'scheduled', 'sub_6479_c', now() + interval '1 year', false),
  ('00000000-0000-4000-8000-0000006479b2', '00000000-0000-4000-8000-000000647902', '00000000-0000-4000-8000-0000006479a1', 1, 'active', 'sub_6479_d', now() + interval '1 day', true),
  ('00000000-0000-4000-8000-0000006479b3', '00000000-0000-4000-8000-000000647903', '00000000-0000-4000-8000-0000006479a1', 1, 'active', 'sub_6479_e', now() + interval '1 day', true);

-- ━━━ A live row is never offered ━━━
select is(public.premier_take_over_notice('00000000-0000-4000-8000-0000006479b0') ->> 'code', 'not_ended',
  'a running subscription is not offered');

-- ━━━ The guest's year ends: the owner is offered it once ━━━
select public.premier_subscription_sync('00000000-0000-4000-8000-0000006479b0', '{"subscription_id":"sub_6479_a","status":"canceled"}'::jsonb);
select is((select premier_tier from public.places where id = '00000000-0000-4000-8000-000000647900'), 0::smallint,
  'the place is Standard');
select is(public.premier_take_over_notice('00000000-0000-4000-8000-0000006479b0') ->> 'new', 'true',
  'the first offer writes the owner''s row');
select is(public.premier_take_over_notice('00000000-0000-4000-8000-0000006479b0') ->> 'new', 'false',
  'the same end again writes nothing');
select is(
  (select count(*)::int from public.consumer_notifications where kind = 'premier_take_over' and payload ->> 'subscription_id' = '00000000-0000-4000-8000-0000006479b0'),
  1, 'one premier_take_over row per ended subscription');
select is(
  (select consumer_id from public.consumer_notifications where kind = 'premier_take_over' and payload ->> 'subscription_id' = '00000000-0000-4000-8000-0000006479b0'),
  '00000000-0000-4000-8000-0000006479a2'::uuid, 'the row is the owner''s, not the payer''s');
select is(
  (select payload ->> 'place_id' from public.consumer_notifications where kind = 'premier_take_over' and payload ->> 'subscription_id' = '00000000-0000-4000-8000-0000006479b0'),
  '00000000-0000-4000-8000-000000647900', 'the row names the place to subscribe');

-- ━━━ No offer: a scheduled take-over, an unclaimed place, the owner paid ━━━
select public.premier_subscription_sync('00000000-0000-4000-8000-0000006479b1', '{"subscription_id":"sub_6479_b","status":"canceled"}'::jsonb);
select is(public.premier_take_over_notice('00000000-0000-4000-8000-0000006479b1') ->> 'code', 'take_over_scheduled',
  'a scheduled take-over: no offer');
select public.premier_subscription_sync('00000000-0000-4000-8000-0000006479b2', '{"subscription_id":"sub_6479_d","status":"canceled"}'::jsonb);
select is(public.premier_take_over_notice('00000000-0000-4000-8000-0000006479b2') ->> 'code', 'no_owner',
  'an unclaimed place: no offer');
select public.premier_subscription_sync('00000000-0000-4000-8000-0000006479b3', '{"subscription_id":"sub_6479_e","status":"canceled"}'::jsonb);
select is(public.premier_take_over_notice('00000000-0000-4000-8000-0000006479b3') ->> 'code', 'owner_paid',
  'the owner paid it: no offer');
select is(
  (select count(*)::int from public.consumer_notifications where kind = 'premier_take_over'
     and payload ->> 'subscription_id' in ('00000000-0000-4000-8000-0000006479b1', '00000000-0000-4000-8000-0000006479b2', '00000000-0000-4000-8000-0000006479b3')),
  0, 'and no rows for them');

-- ━━━ Grants ━━━
select ok(not has_function_privilege('authenticated', 'public.premier_take_over_notice(uuid)', 'execute'),
  'clients cannot call the writer');

select * from finish();
rollback;
