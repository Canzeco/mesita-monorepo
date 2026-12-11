-- MESITA-6466 — the add-a-place checkout selling Pro or Max as a yearly
-- subscription (pricing plan step 3). A row is `pack` unless the start says
-- `subscription`; a subscription always carries a plan, and takes a partner
-- code like any add (MESITA-6577, Pato 2026-12-11: the code works on the
-- purchase that adds the place) with the discount rule binding it; one row
-- per Stripe subscription; place_create_open is still one
-- function and its old calls are unchanged. Once the place exists, the add's
-- subscription is adopted into premier_subscriptions under the payment row's
-- id (premier_subscription_sync, adopt): an active row, premier_active true,
-- the level written, and a second runner rewrites the same row. Money rule (MVP).

begin;

create extension if not exists pgtap with schema public;

select plan(14);

insert into auth.users (id) values ('00000000-0000-4000-8000-000000006466');
insert into public.consumers (id) values ('00000000-0000-4000-8000-000000006466');
insert into public.places (id, slug, status, content_status, currency, name) values
  ('00000000-0000-4000-8000-000000646600', 'mesita-646600-probe', 'active', 'ready', 'USD', 'Add Subscription Probe');

-- ━━━ The columns and the one function ━━━
select has_column('public', 'place_creation_payments', 'plan_mode', 'place_creation_payments.plan_mode exists');
select has_column('public', 'place_creation_payments', 'stripe_subscription_id', 'place_creation_payments.stripe_subscription_id exists');
select is(
  (select count(*)::int from pg_proc where pronamespace = 'public'::regnamespace and proname = 'place_create_open'),
  1,
  'place_create_open is one function, no overload'
);

-- ━━━ The old call: a one-time row, as before ━━━
select is(
  (select r -> 'row' ->> 'plan_mode'
     from place_create_open('00000000-0000-4000-8000-000000006466', 'g_6466_old', 'Old', 1000, false) r),
  'pack',
  'a start that names no mode opens a pack row'
);

-- ━━━ A subscription start: US$10 + US$1,000 fits ━━━
select is(
  (select array[r -> 'row' ->> 'plan_mode', r -> 'row' ->> 'amount_cents', r -> 'row' ->> 'plan_tier']
     from place_create_open(
       p_consumer_id := '00000000-0000-4000-8000-000000006466', p_google_place_id := 'g_6466_max', p_name := 'Max',
       p_amount_cents := 101000, p_livemode := false, p_max_open := 3,
       p_plan_tier := 2::smallint, p_place_amount_cents := 1000, p_plan_amount_cents := 100000,
       p_plan_mode := 'subscription') r),
  array['subscription', '101000', '2'],
  'a subscription start stores its mode and the US$1,010 total'
);

-- ━━━ The table's rules ━━━
select throws_ok(
  $$insert into public.place_creation_payments (consumer_id, google_place_id, amount_cents, livemode, plan_tier, place_amount_cents, plan_amount_cents, plan_mode)
    values ('00000000-0000-4000-8000-000000006466', 'g_6466_bad', 1000, false, 0, 1000, 0, 'subscription')$$,
  '23514', null,
  'a subscription without a plan is refused'
);
-- MESITA-6577: Pro at add with a code: US$110 list, US$11 off the first invoice.
select lives_ok(
  $$insert into public.place_creation_payments (consumer_id, google_place_id, amount_cents, livemode, plan_tier, place_amount_cents, plan_amount_cents, plan_mode,
                                                partner_code, list_amount_cents, discount_cents)
    values ('00000000-0000-4000-8000-000000006466', 'g_6466_code', 9900, false, 1, 900, 9000, 'subscription', 'MESA2026', 11000, 1100)$$,
  'a subscription at add takes a partner code (MESITA-6577)'
);
select throws_ok(
  $$insert into public.place_creation_payments (consumer_id, google_place_id, amount_cents, livemode, plan_tier, place_amount_cents, plan_amount_cents, plan_mode,
                                                partner_code, list_amount_cents, discount_cents)
    values ('00000000-0000-4000-8000-000000006466', 'g_6466_code_bad', 11000, false, 1, 1000, 10000, 'subscription', 'MESA2026', 11000, 1100)$$,
  '23514', null,
  'a subscription with a code still charges the list less the discount'
);
select throws_ok(
  $$insert into public.place_creation_payments (consumer_id, google_place_id, amount_cents, livemode, plan_mode)
    values ('00000000-0000-4000-8000-000000006466', 'g_6466_mode', 1000, false, 'yearly')$$,
  '23514', null,
  'an unknown mode is refused'
);
update public.place_creation_payments set stripe_subscription_id = 'sub_6466_a' where google_place_id = 'g_6466_max';
select throws_ok(
  $$update public.place_creation_payments set stripe_subscription_id = 'sub_6466_a' where google_place_id = 'g_6466_old'$$,
  '23505', null,
  'one payment row per Stripe subscription'
);

-- ━━━ The place exists: the subscription is adopted under the payment row's id ━━━
select is(
  public.premier_subscription_sync(
    (select id from public.place_creation_payments where google_place_id = 'g_6466_max'),
    jsonb_build_object('subscription_id', 'sub_6466_a', 'session_id', 'cs_6466_a', 'status', 'active', 'tier', 2,
      'current_period_end', '2027-12-09T12:00:00Z', 'cancel_at_period_end', false, 'adopt', true, 'livemode', false,
      'place_id', '00000000-0000-4000-8000-000000646600', 'payer_id', '00000000-0000-4000-8000-000000006466')) ->> 'outcome',
  'synced',
  'the add''s subscription is adopted once the place exists'
);
select is(
  (select array[status, tier::text, payer_id::text, stripe_subscription_id] from public.premier_subscriptions
    where id = (select id from public.place_creation_payments where google_place_id = 'g_6466_max')),
  array['active', '2', '00000000-0000-4000-8000-000000006466', 'sub_6466_a'],
  'one active premier_subscriptions row, the payer and the tier the add''s'
);
select ok(public.premier_active('00000000-0000-4000-8000-000000646600'), 'premier_active is true for the new place');
-- A second runner rewrites the same row: no second row.
select is(
  (select public.premier_subscription_sync(
     (select id from public.place_creation_payments where google_place_id = 'g_6466_max'),
     jsonb_build_object('subscription_id', 'sub_6466_a', 'status', 'active', 'tier', 2, 'adopt', true,
       'place_id', '00000000-0000-4000-8000-000000646600', 'payer_id', '00000000-0000-4000-8000-000000006466')) ->> 'outcome')
   || ':' || (select count(*) from public.premier_subscriptions where place_id = '00000000-0000-4000-8000-000000646600')::text,
  'synced:1',
  'a second runner rewrites the same row'
);

select * from finish();

rollback;
