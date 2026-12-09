-- MESITA-6464 — the Premier level reads subscriptions (pricing step 2, part
-- 4): place_premier_recompute takes the higher of the one-time years
-- (place_manual_premier) and the live subscription row (active or past_due).
-- A reservation (pending_checkout, unknown) grants nothing; past_due keeps
-- the level; canceled drops it. place_premiers_recompute_due also sweeps
-- places with a live subscription row. Money rule (MVP tests).

begin;

create extension if not exists pgtap with schema public;

select plan(11);

insert into public.places (id, slug, status, content_status, currency, name) values
  ('00000000-0000-4000-8000-000000646400', 'mesita-646400-probe', 'active', 'ready', 'USD', 'Tier Pack Pro Sub Max'),
  ('00000000-0000-4000-8000-000000646401', 'mesita-646401-probe', 'active', 'ready', 'USD', 'Tier Pack Max Sub Pro'),
  ('00000000-0000-4000-8000-000000646402', 'mesita-646402-probe', 'active', 'ready', 'USD', 'Tier Reservations'),
  ('00000000-0000-4000-8000-000000646403', 'mesita-646403-probe', 'active', 'ready', 'USD', 'Tier Past Due'),
  ('00000000-0000-4000-8000-000000646404', 'mesita-646404-probe', 'active', 'ready', 'USD', 'Tier Sweep');

-- ━━━ Pack + subscription → the higher tier ━━━
insert into public.place_manual_premier (place_id, tier, starts_at, ends_at, source, request_id) values
  ('00000000-0000-4000-8000-000000646400', 1, now() - interval '1 day', now() + interval '300 days', 'purchase', 'c9-a'),
  ('00000000-0000-4000-8000-000000646401', 2, now() - interval '1 day', now() + interval '300 days', 'purchase', 'c9-b');
insert into public.premier_subscriptions (place_id, tier, status) values
  ('00000000-0000-4000-8000-000000646400', 2, 'active'),
  ('00000000-0000-4000-8000-000000646401', 1, 'active');

select is(public.place_premier_recompute('00000000-0000-4000-8000-000000646400'), 2::smallint,
  'a Pro year and an active Max subscription: the level is Max');
select is((select premier_tier from public.places where id = '00000000-0000-4000-8000-000000646400'), 2::smallint,
  'the recompute writes the higher tier to places.premier_tier');
select is(public.place_premier_recompute('00000000-0000-4000-8000-000000646401'), 2::smallint,
  'a Max year and an active Pro subscription: the level stays Max');

-- ━━━ A reservation grants nothing ━━━
insert into public.premier_subscriptions (place_id, tier, status)
values ('00000000-0000-4000-8000-000000646402', 2, 'pending_checkout');
select is(public.place_premier_recompute('00000000-0000-4000-8000-000000646402'), 0::smallint,
  'pending_checkout grants no level');

update public.premier_subscriptions set status = 'unknown'
 where place_id = '00000000-0000-4000-8000-000000646402';
select is(public.place_premier_recompute('00000000-0000-4000-8000-000000646402'), 0::smallint,
  'unknown grants no level');

update public.premier_subscriptions set status = 'scheduled'
 where place_id = '00000000-0000-4000-8000-000000646402';
select is(public.place_premier_recompute('00000000-0000-4000-8000-000000646402'), 0::smallint,
  'scheduled (not started) grants no level');

-- ━━━ past_due keeps the tier; canceled drops it ━━━
insert into public.premier_subscriptions (place_id, tier, status)
values ('00000000-0000-4000-8000-000000646403', 1, 'active');
select public.place_premier_recompute('00000000-0000-4000-8000-000000646403');
update public.premier_subscriptions set status = 'past_due'
 where place_id = '00000000-0000-4000-8000-000000646403';
select is(public.place_premier_recompute('00000000-0000-4000-8000-000000646403'), 1::smallint,
  'past_due keeps the tier while Stripe retries');

update public.premier_subscriptions set status = 'canceled'
 where place_id = '00000000-0000-4000-8000-000000646403';
select is(public.place_premier_recompute('00000000-0000-4000-8000-000000646403'), 0::smallint,
  'canceled drops the place to Standard');

-- ━━━ The 5-minute sweep reaches subscription places ━━━
insert into public.premier_subscriptions (place_id, tier, status)
values ('00000000-0000-4000-8000-000000646404', 2, 'active');
select public.place_premiers_recompute_due();
select is((select premier_tier from public.places where id = '00000000-0000-4000-8000-000000646404'), 2::smallint,
  'the sweep gives a level to a place whose only source is an active subscription');

update public.premier_subscriptions set status = 'refunded_duplicate'
 where place_id = '00000000-0000-4000-8000-000000646404';
select public.place_premiers_recompute_due();
select is((select premier_tier from public.places where id = '00000000-0000-4000-8000-000000646404'), 0::smallint,
  'the sweep drops the level once the row has ended');

select ok(
  not has_function_privilege('anon', 'public.place_premier_recompute(uuid)', 'EXECUTE')
    and not has_function_privilege('authenticated', 'public.place_premier_recompute(uuid)', 'EXECUTE')
    and not has_function_privilege('authenticated', 'public.place_premiers_recompute_due()', 'EXECUTE')
    and has_function_privilege('service_role', 'public.place_premier_recompute(uuid)', 'EXECUTE'),
  'the recompute stays service-role only'
);

select * from finish();

rollback;
