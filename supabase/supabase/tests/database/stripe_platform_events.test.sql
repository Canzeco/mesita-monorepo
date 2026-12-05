-- MESITA-5672 — Stripe's events on Mesita's own account: the replay table
-- is EF-only and holds an event id once; a pack's purchase can read
-- disputed, and the settle never adds days to a disputed one.

begin;

create extension if not exists pgtap with schema public;

select plan(7);

insert into auth.users (id) values ('00000000-0000-4000-8000-0000000a5672');
insert into public.consumers (id) values ('00000000-0000-4000-8000-0000000a5672');
insert into public.places (id, slug, status, content_status, currency, name) values
  ('00000000-0000-4000-8000-000000567200', 'mesita-567200-probe', 'active', 'ready', 'USD', 'Dispute Probe');
update public.place_google set google_name = 'Dispute Probe' where place_id = '00000000-0000-4000-8000-000000567200';

-- ━━━ EF-only ━━━
select ok(
  (select relrowsecurity from pg_class where oid = 'public.stripe_platform_events'::regclass)
    and not exists (select 1 from pg_policies where schemaname = 'public' and tablename = 'stripe_platform_events')
    and not has_table_privilege('anon', 'public.stripe_platform_events', 'SELECT')
    and not has_table_privilege('authenticated', 'public.stripe_platform_events', 'SELECT')
    and not has_table_privilege('authenticated', 'public.stripe_platform_events', 'INSERT')
    and not has_table_privilege('authenticated', 'public.stripe_platform_events', 'DELETE')
    and has_table_privilege('service_role', 'public.stripe_platform_events', 'INSERT'),
  'stripe_platform_events is EF-only: RLS on, no policy, nothing for anon or authenticated'
);

-- ━━━ The replay guard ━━━
select lives_ok(
  $$insert into public.stripe_platform_events (id, type, created) values ('evt_5672_a', 'checkout.session.completed', 1800000000)$$,
  'an event id is recorded'
);
select throws_ok(
  $$insert into public.stripe_platform_events (id, type, created) values ('evt_5672_a', 'checkout.session.completed', 1800000001)$$,
  '23505', null,
  'the same event id a second time is a unique violation: the receiver reads it as a replay'
);
select ok(
  (select processed_at is null and received_at is not null from public.stripe_platform_events where id = 'evt_5672_a'),
  'a recorded event waits with processed_at null until its work committed'
);

-- ━━━ A disputed pack ━━━
insert into public.premier_refill_purchases
  (id, consumer_id, place_id, tier, days, amount_cents, status, paid_at, stripe_checkout_session_id, stripe_payment_intent_id) values
  ('00000000-0000-4000-8000-0000000b5672', '00000000-0000-4000-8000-0000000a5672',
   '00000000-0000-4000-8000-000000567200', 1, 30, 9900, 'paid', now(), 'cs_test_5672_a', 'pi_test_5672_a');

select lives_ok(
  $$update public.premier_refill_purchases set status = 'disputed' where id = '00000000-0000-4000-8000-0000000b5672'$$,
  'a purchase can read disputed'
);
select is(
  premier_refill_settle('00000000-0000-4000-8000-0000000b5672', 'pi_test_5672_a'),
  jsonb_build_object('outcome', 'disputed', 'replayed', true, 'ends_at', null, 'code', null),
  'the settle answers a disputed purchase as a replay'
);
select ok(
  not exists (select 1 from public.place_manual_premier where place_id = '00000000-0000-4000-8000-000000567200')
    and (select status = 'disputed' from public.premier_refill_purchases where id = '00000000-0000-4000-8000-0000000b5672'),
  'a disputed purchase is granted no days and stays disputed'
);

select * from finish();
rollback;
