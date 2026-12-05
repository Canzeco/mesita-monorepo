-- MESITA-5672 — Stripe's events on Mesita's own account: the replay table
-- is EF-only and holds an event id once; a pack's purchase can read
-- disputed, and the settle never adds days to a disputed one.
--
-- MESITA-5874 — a delivery that died or failed: the retry takes the row with
-- the receiver's one conditional UPDATE (a dead row once, a fresh row never,
-- a finished row never); the nightly money check shows an event on either
-- table still unprocessed a day on, and not one that finished or is fresh.

begin;

create extension if not exists pgtap with schema public;

select plan(16);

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

-- ━━━ MESITA-5874: the retry's take (duplicateVerdict's UPDATE) ━━━
-- What the receiver sends, with the window 10 minutes.
create function pg_temp.take(p_id text) returns integer language sql as $$
  with t as (
    update public.stripe_platform_events
       set received_at = now(), last_error = null
     where id = p_id and processed_at is null
       and (last_error is not null or received_at < now() - interval '10 minutes')
    returning 1)
  select count(*)::int from t;
$$;

insert into public.stripe_platform_events (id, type, created, received_at, processed_at, last_error) values
  ('evt_5874_dead', 'charge.refunded', 1800000000, now() - interval '11 minutes', null, null),
  ('evt_5874_fresh', 'charge.refunded', 1800000000, now() - interval '1 minute', null, null),
  ('evt_5874_failed', 'charge.refunded', 1800000000, now() - interval '1 minute', null, 'row_busy: premier_refill x is open'),
  ('evt_5874_done', 'charge.refunded', 1800000000, now() - interval '2 days', now() - interval '2 days', null);

select is(pg_temp.take('evt_5874_dead'), 1, 'a delivery that died (unprocessed, past the window) is taken by the retry');
select is(pg_temp.take('evt_5874_dead'), 0, 'and only once: a second retry at the same moment finds it being worked on');
select is(pg_temp.take('evt_5874_fresh'), 0, 'a delivery working now (fresh, no failure) is not taken');
select is(pg_temp.take('evt_5874_failed'), 1, 'a delivery that failed (last_error) is taken at once');
select ok(
  (select last_error is null and received_at = now() from public.stripe_platform_events where id = 'evt_5874_failed'),
  'the take clears the note and starts the window again'
);
select is(pg_temp.take('evt_5874_done'), 0, 'a finished event is never taken: it is a replay');

-- ━━━ MESITA-5874: the nightly money check ━━━
update public.stripe_platform_events set received_at = now() - interval '4 days', last_error = 'row_busy: premier_refill x is open'
 where id = 'evt_5874_failed';
insert into public.stripe_connect_events (id, account, type, created, received_at, processed_at) values
  ('evt_5874_connect_dead', 'acct_5874', 'charge.dispute.closed', 1800000000, now() - interval '2 days', null),
  ('evt_5874_connect_done', 'acct_5874', 'charge.dispute.closed', 1800000000, now() - interval '2 days', now() - interval '2 days');

create temp table run_5874 as select * from public.wallet_reconcile_run();

select ok(
  (select run_ok and run_found >= 2 from run_5874 where run_check = 'stripe_event_unfinished'),
  'the nightly check stripe_event_unfinished runs and finds'
);
select ok(
  exists (select 1 from public.wallet_reconcile_findings
           where check_key = 'stripe_event_unfinished' and subject_kind = 'stripe_event'
             and detail ->> 'event_id' = 'evt_5874_failed'
             and detail ->> 'last_error' = 'row_busy: premier_refill x is open')
    and exists (select 1 from public.wallet_reconcile_findings
                 where check_key = 'stripe_event_unfinished' and detail ->> 'event_id' = 'evt_5874_connect_dead'),
  'a refund Stripe gave up on (a day unprocessed, with why) and a dead Connect event are findings'
);
select ok(
  not exists (select 1 from public.wallet_reconcile_findings
               where check_key = 'stripe_event_unfinished'
                 and detail ->> 'event_id' in ('evt_5874_done', 'evt_5874_connect_done', 'evt_5874_fresh', 'evt_5874_dead', 'evt_5672_a')),
  'an event that finished, or whose attempt is less than a day old, is not'
);

select * from finish();
rollback;
