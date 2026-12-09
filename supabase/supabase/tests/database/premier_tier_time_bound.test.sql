-- MESITA-6483 (C27) — a Premier year that has ended stops granting the tier
-- even if Stripe's last event is lost: place_premier_recompute counts an
-- active or past_due row only while its current_period_end is null or less
-- than 3 days past. The operator override and the one-time years still
-- count as before. Money rule (MVP tests).

begin;

create extension if not exists pgtap with schema public;

select plan(9);

insert into public.places (id, slug, status, content_status, currency, name) values
  ('00000000-0000-4000-8000-000000648300', 'mesita-648300-probe', 'active', 'ready', 'USD', 'Bound Active Lapsed'),
  ('00000000-0000-4000-8000-000000648301', 'mesita-648301-probe', 'active', 'ready', 'USD', 'Bound Past Due Lapsed'),
  ('00000000-0000-4000-8000-000000648302', 'mesita-648302-probe', 'active', 'ready', 'USD', 'Bound In Grace'),
  ('00000000-0000-4000-8000-000000648303', 'mesita-648303-probe', 'active', 'ready', 'USD', 'Bound No Period'),
  ('00000000-0000-4000-8000-000000648304', 'mesita-648304-probe', 'active', 'ready', 'USD', 'Bound Override Lapsed'),
  ('00000000-0000-4000-8000-000000648305', 'mesita-648305-probe', 'active', 'ready', 'USD', 'Bound Override Live'),
  ('00000000-0000-4000-8000-000000648306', 'mesita-648306-probe', 'active', 'ready', 'USD', 'Bound Pack'),
  ('00000000-0000-4000-8000-000000648307', 'mesita-648307-probe', 'active', 'ready', 'USD', 'Bound Sweep');

insert into public.premier_subscriptions (place_id, tier, status, current_period_end, tier_override, tier_override_until) values
  ('00000000-0000-4000-8000-000000648300', 2, 'active',   now() - interval '4 days', null, null),
  ('00000000-0000-4000-8000-000000648301', 2, 'past_due', now() - interval '4 days', null, null),
  ('00000000-0000-4000-8000-000000648302', 1, 'past_due', now() - interval '1 day',  null, null),
  ('00000000-0000-4000-8000-000000648303', 1, 'active',   null,                      null, null),
  ('00000000-0000-4000-8000-000000648304', 1, 'active',   now() - interval '4 days', 2, now() + interval '10 days'),
  ('00000000-0000-4000-8000-000000648305', 1, 'active',   now() + interval '200 days', 2, now() + interval '10 days'),
  ('00000000-0000-4000-8000-000000648306', 2, 'active',   now() - interval '4 days', null, null);

insert into public.place_manual_premier (place_id, tier, starts_at, ends_at, source, request_id) values
  ('00000000-0000-4000-8000-000000648306', 1, now() - interval '1 day', now() + interval '300 days', 'purchase', 'c27-pack');

-- ━━━ The bound ━━━
select is(public.place_premier_recompute('00000000-0000-4000-8000-000000648300'), 0::smallint,
  'an active row whose period ended 4 days ago grants nothing');
select is(public.place_premier_recompute('00000000-0000-4000-8000-000000648301'), 0::smallint,
  'a past_due row whose period ended 4 days ago grants nothing');
select is(public.place_premier_recompute('00000000-0000-4000-8000-000000648302'), 1::smallint,
  'a past_due row 1 day past its period end still grants (inside the 3-day grace)');
select is(public.place_premier_recompute('00000000-0000-4000-8000-000000648303'), 1::smallint,
  'a live row with no period yet still grants');

-- ━━━ The override keeps its precedence, but never revives a lapsed row ━━━
select is(public.place_premier_recompute('00000000-0000-4000-8000-000000648304'), 0::smallint,
  'a live operator override does not keep a lapsed row granting');
select is(public.place_premier_recompute('00000000-0000-4000-8000-000000648305'), 2::smallint,
  'inside the period, the operator override still wins over the row tier');

-- ━━━ The one-time years still count ━━━
select is(public.place_premier_recompute('00000000-0000-4000-8000-000000648306'), 1::smallint,
  'a running Pro year still grants Pro beside a lapsed Max row');

-- ━━━ The 5-minute sweep drops a lapsed place ━━━
insert into public.premier_subscriptions (place_id, tier, status, current_period_end)
values ('00000000-0000-4000-8000-000000648307', 2, 'active', now() + interval '30 days');
select public.place_premiers_recompute_due();
update public.premier_subscriptions set current_period_end = now() - interval '4 days'
 where place_id = '00000000-0000-4000-8000-000000648307';
select public.place_premiers_recompute_due();
select is((select premier_tier from public.places where id = '00000000-0000-4000-8000-000000648307'), 0::smallint,
  'the sweep drops a place whose only row lapsed with no end event');

select ok(
  not has_function_privilege('anon', 'public.place_premier_recompute(uuid)', 'EXECUTE')
    and not has_function_privilege('authenticated', 'public.place_premier_recompute(uuid)', 'EXECUTE')
    and has_function_privilege('service_role', 'public.place_premier_recompute(uuid)', 'EXECUTE'),
  'the recompute stays service-role only'
);

select * from finish();

rollback;
