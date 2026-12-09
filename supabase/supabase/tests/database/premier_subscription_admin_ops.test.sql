-- MESITA-6465 — admin-premier-ops' SQL (pricing step 2, part 5): the tier
-- override counts only on a live row and only until its date, writes its
-- audit row in the same transaction, and a resync (premier_subscription_sync
-- with the same state twice) leaves the same row. Money rule (MVP tests).

begin;

create extension if not exists pgtap with schema public;

select plan(12);

insert into public.places (id, slug, status, content_status, currency, name) values
  ('00000000-0000-4000-8000-000000646500', 'mesita-646500-probe', 'active', 'ready', 'USD', 'Ops Override'),
  ('00000000-0000-4000-8000-000000646501', 'mesita-646501-probe', 'active', 'ready', 'USD', 'Ops Reservation');

insert into public.premier_subscriptions (id, place_id, tier, status, stripe_subscription_id) values
  ('00000000-0000-4000-8000-0000006465a0', '00000000-0000-4000-8000-000000646500', 1, 'active', 'sub_ops_6465'),
  ('00000000-0000-4000-8000-0000006465a1', '00000000-0000-4000-8000-000000646501', 2, 'pending_checkout', null);
select public.place_premier_recompute('00000000-0000-4000-8000-000000646500');

-- ━━━ The override on a live row ━━━
select is(
  public.premier_subscription_set_override('00000000-0000-4000-8000-0000006465a0', 2::smallint, now() + interval '30 days', null, 'webhook read Pro') ->> 'outcome',
  'set', 'an override on an active row is set');
select is((select premier_tier from public.places where id = '00000000-0000-4000-8000-000000646500'), 2::smallint,
  'the override raises the place to Max at once');
select is(
  (select count(*)::int from public.admin_operator_events
    where source = 'admin-premier-ops' and place_id = '00000000-0000-4000-8000-000000646500'
      and detail ->> 'action' = 'set_tier_override'
      and (detail -> 'before' ->> 'place_tier')::int = 1 and (detail -> 'after' ->> 'place_tier')::int = 2),
  1, 'the audit row names the action, before and after, in the same transaction');

-- ━━━ It never grants a level without a paid plan ━━━
select is(
  public.premier_subscription_set_override('00000000-0000-4000-8000-0000006465a1', 2::smallint, now() + interval '30 days', null, 'probe') ->> 'outcome',
  'not_live', 'a reservation takes no override');
select is((select tier_override from public.premier_subscriptions where id = '00000000-0000-4000-8000-0000006465a1'), null::smallint,
  'the refused override wrote nothing');
select is(
  public.premier_subscription_set_override('00000000-0000-4000-8000-0000006465a0', 2::smallint, now() - interval '1 minute', null, 'probe') ->> 'outcome',
  'bad_until', 'an override ending in the past is refused');

-- ━━━ It ends on its date ━━━
update public.premier_subscriptions set tier_override_until = now() - interval '1 second'
 where id = '00000000-0000-4000-8000-0000006465a0';
select is(public.place_premier_recompute('00000000-0000-4000-8000-000000646500'), 1::smallint,
  'an override past its date no longer counts: the row''s own tier again');

-- ━━━ Clearing ━━━
select is(
  public.premier_subscription_set_override('00000000-0000-4000-8000-0000006465a0', null, null, null, 'done') ->> 'outcome',
  'cleared', 'tier null clears the override');
select ok(
  (select tier_override is null and tier_override_until is null from public.premier_subscriptions
    where id = '00000000-0000-4000-8000-0000006465a0'),
  'both override columns are cleared together');

-- ━━━ A resync twice leaves the same row ━━━
select public.premier_subscription_sync('00000000-0000-4000-8000-0000006465a0', jsonb_build_object(
  'subscription_id', 'sub_ops_6465', 'status', 'active', 'tier', 1,
  'current_period_end', '2028-01-01T00:00:00Z', 'cancel_at_period_end', false, 'adopt', false));
create temp table ops_first on commit drop as
  select status, tier, stripe_subscription_id, current_period_end, cancel_at_period_end, tier_override
    from public.premier_subscriptions where id = '00000000-0000-4000-8000-0000006465a0';
select public.premier_subscription_sync('00000000-0000-4000-8000-0000006465a0', jsonb_build_object(
  'subscription_id', 'sub_ops_6465', 'status', 'active', 'tier', 1,
  'current_period_end', '2028-01-01T00:00:00Z', 'cancel_at_period_end', false, 'adopt', false));
select results_eq(
  $$ select status, tier, stripe_subscription_id, current_period_end, cancel_at_period_end, tier_override
       from public.premier_subscriptions where id = '00000000-0000-4000-8000-0000006465a0' $$,
  $$ select * from ops_first $$,
  'the same Stripe state synced twice leaves the same row');

-- ━━━ Grants ━━━
select ok(
  not has_function_privilege('authenticated', 'public.premier_subscription_set_override(uuid, smallint, timestamp with time zone, uuid, text)', 'EXECUTE'),
  'authenticated cannot set an override');
select ok(
  has_function_privilege('service_role', 'public.premier_subscription_set_override(uuid, smallint, timestamp with time zone, uuid, text)', 'EXECUTE'),
  'service_role (admin-premier-ops) can');

select * from finish();
rollback;
