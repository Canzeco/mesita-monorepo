-- MESITA-6463 — the webhook's one transition (pricing step 2, part 3):
-- premier_subscription_sync locks the row and rewrites it from Stripe's
-- state, recomputes the level, never revives a terminal row, answers a
-- second live row `duplicate` without writing, and retires the payer's row
-- when an owner's scheduled subscription starts. premier_subscription_mark_
-- duplicate writes refunded_duplicate with the refund id. Money rule (MVP).

begin;

create extension if not exists pgtap with schema public;

select plan(19);

insert into public.places (id, slug, status, content_status, currency, name) values
  ('00000000-0000-4000-8000-000000646300', 'mesita-646300-probe', 'active', 'ready', 'USD', 'Webhook Paid'),
  ('00000000-0000-4000-8000-000000646301', 'mesita-646301-probe', 'active', 'ready', 'USD', 'Webhook Takeover'),
  ('00000000-0000-4000-8000-000000646302', 'mesita-646302-probe', 'active', 'ready', 'USD', 'Webhook Adopt');

select has_column('public', 'stripe_platform_events', 'error_code', 'stripe_platform_events records an error code');
select has_column('public', 'stripe_platform_events', 'error_detail', 'stripe_platform_events records an error detail');
select has_column('public', 'premier_subscriptions', 'stripe_refund_id', 'premier_subscriptions stores a duplicate''s refund');

-- ━━━ A paid reservation goes active; the level follows ━━━
insert into public.premier_subscriptions (id, place_id, tier, status, stripe_checkout_session_id, expires_at)
values ('00000000-0000-4000-8000-0000006463a0', '00000000-0000-4000-8000-000000646300', 1, 'pending_checkout', 'cs_6463_a', now() + interval '30 minutes');

select is(
  public.premier_subscription_sync('00000000-0000-4000-8000-0000006463a0',
    '{"subscription_id":"sub_6463_a","status":"active","tier":1,"current_period_end":"2028-01-01T00:00:00Z","cancel_at_period_end":false,"place_id":"00000000-0000-4000-8000-000000646300"}'::jsonb) ->> 'outcome',
  'synced', 'a paid Checkout syncs its reservation');
select is((select status from public.premier_subscriptions where id = '00000000-0000-4000-8000-0000006463a0'), 'active',
  'pending_checkout → active');
select is((select premier_tier from public.places where id = '00000000-0000-4000-8000-000000646300'), 1::smallint,
  'the transition recomputes the place''s level');

select is(
  public.premier_subscription_sync('00000000-0000-4000-8000-0000006463a0',
    '{"subscription_id":"sub_6463_a","status":"active","tier":1,"current_period_end":"2028-01-01T00:00:00Z","cancel_at_period_end":false}'::jsonb) ->> 'from',
  'active', 'the same state again is a no-op rewrite from active');

-- ━━━ Metadata naming another place writes nothing ━━━
select is(
  public.premier_subscription_sync('00000000-0000-4000-8000-0000006463a0',
    '{"subscription_id":"sub_6463_a","status":"canceled","place_id":"00000000-0000-4000-8000-000000646301"}'::jsonb) ->> 'outcome',
  'metadata_mismatch', 'metadata for another place: metadata_mismatch');
select is((select status from public.premier_subscriptions where id = '00000000-0000-4000-8000-0000006463a0'), 'active',
  'and the row is unchanged');

-- ━━━ A second live row is a duplicate, unwritten; then refunded_duplicate ━━━
select is(
  public.premier_subscription_sync('00000000-0000-4000-8000-0000006463a1',
    '{"subscription_id":"sub_6463_dup","session_id":"cs_6463_dup","status":"active","tier":1,"place_id":"00000000-0000-4000-8000-000000646300","adopt":true}'::jsonb) ->> 'outcome',
  'duplicate', 'a paid Checkout for a place already live: duplicate');
select is((select count(*)::int from public.premier_subscriptions where place_id = '00000000-0000-4000-8000-000000646300'), 1,
  'the duplicate wrote no row');
select is(
  public.premier_subscription_mark_duplicate('00000000-0000-4000-8000-0000006463a1', 're_6463',
    '{"subscription_id":"sub_6463_dup","tier":1,"place_id":"00000000-0000-4000-8000-000000646300"}'::jsonb) ->> 'outcome',
  'refunded_duplicate', 'after the refund, mark_duplicate records it');
select is((select stripe_refund_id from public.premier_subscriptions where id = '00000000-0000-4000-8000-0000006463a1' and status = 'refunded_duplicate'),
  're_6463', 'refunded_duplicate carries the refund id');

-- ━━━ Canceled drops the level and never revives ━━━
select public.premier_subscription_sync('00000000-0000-4000-8000-0000006463a0', '{"subscription_id":"sub_6463_a","status":"canceled"}'::jsonb);
select is((select premier_tier from public.places where id = '00000000-0000-4000-8000-000000646300'), 0::smallint,
  'canceled drops the level at once');
select is(
  public.premier_subscription_sync('00000000-0000-4000-8000-0000006463a0', '{"subscription_id":"sub_6463_a","status":"active"}'::jsonb) ->> 'outcome',
  'terminal', 'a canceled row never turns active again');

-- ━━━ An owner's scheduled subscription starts: the payer's row retires first ━━━
insert into public.premier_subscriptions (id, place_id, tier, status, stripe_subscription_id, cancel_at_period_end) values
  ('00000000-0000-4000-8000-0000006463b0', '00000000-0000-4000-8000-000000646301', 1, 'active', 'sub_6463_payer', true),
  ('00000000-0000-4000-8000-0000006463b1', '00000000-0000-4000-8000-000000646301', 2, 'scheduled', 'sub_6463_owner', false);
select public.premier_subscription_sync('00000000-0000-4000-8000-0000006463b1', '{"subscription_id":"sub_6463_owner","status":"active","tier":2}'::jsonb);
select is(
  (select array_agg(status order by id) from public.premier_subscriptions where place_id = '00000000-0000-4000-8000-000000646301'),
  array['canceled', 'active'], 'scheduled → active retires the payer''s live row in the same transaction');

-- ━━━ A written-back row frees a reservation that stood in its way ━━━
insert into public.premier_subscriptions (id, place_id, tier, status, stripe_checkout_session_id, expires_at)
values ('00000000-0000-4000-8000-0000006463c0', '00000000-0000-4000-8000-000000646302', 1, 'pending_checkout', 'cs_6463_other', now() + interval '30 minutes');
select is(
  public.premier_subscription_sync('00000000-0000-4000-8000-0000006463c1',
    '{"subscription_id":"sub_6463_c","session_id":"cs_6463_c","status":"active","tier":2,"place_id":"00000000-0000-4000-8000-000000646302","adopt":true}'::jsonb) ->> 'released_session_id',
  'cs_6463_other', 'a paid Checkout whose row was released is written back; the other reservation is deleted and named');

select ok(
  not has_function_privilege('anon', 'public.premier_subscription_sync(uuid, jsonb)', 'EXECUTE')
    and not has_function_privilege('authenticated', 'public.premier_subscription_sync(uuid, jsonb)', 'EXECUTE')
    and has_function_privilege('service_role', 'public.premier_subscription_sync(uuid, jsonb)', 'EXECUTE'),
  'premier_subscription_sync is service-role only');
select ok(
  not has_function_privilege('anon', 'public.premier_subscription_mark_duplicate(uuid, text, jsonb)', 'EXECUTE')
    and not has_function_privilege('authenticated', 'public.premier_subscription_mark_duplicate(uuid, text, jsonb)', 'EXECUTE')
    and has_function_privilege('service_role', 'public.premier_subscription_mark_duplicate(uuid, text, jsonb)', 'EXECUTE'),
  'premier_subscription_mark_duplicate is service-role only');

select * from finish();

rollback;
