-- MESITA-6545 — a place's team gets three pushes per bid: at the start,
-- halfway down the fall (60% with the defaults, minute 20) and in the last 10
-- minutes (minute 30). The money rule (MVP tests): a push is never sent
-- twice, and a bid that is accepting, accepted, cancelled, failed or expired
-- gets no further push. The claim (wallet_bid_team_push_claim) is the gate;
-- the due list (wallet_bid_team_pushes_due) is what the cron offers it.

begin;

create extension if not exists pgtap with schema public;

select plan(41);

insert into public.places (id, slug, status, content_status, currency, name) values
  ('00000000-0000-4000-8000-000000016545', 'mesita-6545-one', 'active', 'generating', 'MXN', 'Team Push One'),
  ('00000000-0000-4000-8000-000000026545', 'mesita-6545-two', 'active', 'generating', 'MXN', 'Team Push Two'),
  ('00000000-0000-4000-8000-000000036545', 'mesita-6545-three', 'active', 'generating', 'MXN', 'Team Push Three');

-- A test-mode MX$1,000 bid sent `p_ago` minutes ago with the default numbers
-- (100% → 20%, 2 points a minute, 40 minutes), to places one and two. No
-- guest: the one-live-bid rule is per guest, and the claim does not read one.
create or replace function pg_temp.bid(p_ago numeric, p_status text default 'live') returns uuid language plpgsql as $$
declare
  v_id uuid;
  v_created timestamptz := now() - make_interval(secs => p_ago * 60);
  v_won boolean := p_status in ('accepting', 'accepted');
begin
  insert into public.wallet_bids (consumer_id, request_id, livemode, currency, amount_cents, start_bps, floor_bps,
                                  decay_bps_per_min, expires_at, card_pm_id, status, created_at,
                                  accepted_place_id, accepted_at, accepted_bonus_bps, bonus_cents, ended_at)
  values (null, gen_random_uuid(), false, 'mxn', 100000, 10000, 2000, 200, v_created + interval '40 minutes',
          'pm_test6545card', p_status, v_created,
          case when v_won then '00000000-0000-4000-8000-000000016545'::uuid end,
          case when v_won then now() end, case when v_won then 9000 end, case when v_won then 90000 end,
          case when p_status in ('accepted', 'expired', 'cancelled', 'failed') then now() end)
  returning id into v_id;
  insert into public.wallet_bid_places (bid_id, place_id) values
    (v_id, '00000000-0000-4000-8000-000000016545'), (v_id, '00000000-0000-4000-8000-000000026545');
  return v_id;
end
$$;
create or replace function pg_temp.claim(p_bid uuid, p_place text, p_stage int) returns boolean language sql as $$
  select public.wallet_bid_team_push_claim(p_bid, p_place::uuid, p_stage::smallint)
$$;
create or replace function pg_temp.due(p_bid uuid) returns text language sql as $$
  select coalesce(string_agg(right(place_id::text, 5) || ':' || stage, ',' order by place_id), '')
    from public.wallet_bid_team_pushes_due(false, 1000) where bid_id = p_bid
$$;
create temp table b (name text primary key, id uuid) on commit drop;
insert into b values
  ('start', pg_temp.bid(0)), ('cap', pg_temp.bid(0.5)), ('m19', pg_temp.bid(19)), ('m20', pg_temp.bid(20)),
  ('m29', pg_temp.bid(29)), ('m30', pg_temp.bid(30)), ('late', pg_temp.bid(31)),
  ('accepting', pg_temp.bid(5, 'accepting')), ('accepted', pg_temp.bid(5, 'accepted')),
  ('cancelled', pg_temp.bid(5, 'cancelled')), ('failed', pg_temp.bid(5, 'failed')),
  ('expired', pg_temp.bid(5, 'expired')), ('past', pg_temp.bid(41));

-- ━━━ EF-only ━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━

select ok(
  not has_table_privilege('anon', 'public.wallet_bid_team_pushes', 'SELECT')
    and not has_table_privilege('authenticated', 'public.wallet_bid_team_pushes', 'SELECT')
    and (select relrowsecurity from pg_class where oid = 'public.wallet_bid_team_pushes'::regclass),
  'wallet_bid_team_pushes is EF-only, RLS on');
select ok(
  not has_function_privilege('anon', 'public.wallet_bid_team_push_claim(uuid, uuid, smallint)', 'EXECUTE')
    and not has_function_privilege('authenticated', 'public.wallet_bid_team_push_claim(uuid, uuid, smallint)', 'EXECUTE'),
  'anon and authenticated cannot claim a push');
select ok(
  not has_function_privilege('anon', 'public.wallet_bid_team_push_done(uuid, uuid, smallint, text)', 'EXECUTE')
    and not has_function_privilege('authenticated', 'public.wallet_bid_team_push_done(uuid, uuid, smallint, text)', 'EXECUTE'),
  'anon and authenticated cannot close a push');
select ok(
  not has_function_privilege('anon', 'public.wallet_bid_team_pushes_due(boolean, integer)', 'EXECUTE')
    and not has_function_privilege('authenticated', 'public.wallet_bid_team_pushes_due(boolean, integer)', 'EXECUTE'),
  'anon and authenticated cannot read the due list');
select ok(
  not has_function_privilege('anon', 'public.wallet_bid_team_stage_due(timestamp with time zone, integer, integer, integer, timestamp with time zone, timestamp with time zone)', 'EXECUTE')
    and not has_function_privilege('authenticated', 'public.wallet_bid_team_stage_due(timestamp with time zone, integer, integer, integer, timestamp with time zone, timestamp with time zone)', 'EXECUTE'),
  'anon and authenticated cannot call the stage rule');

-- ━━━ The stage rule, from the bid's own numbers ━━━━━━━━━━━━━━━━━━━━━━━━━━━

select is(public.wallet_bid_team_stage_due(now(), 10000, 2000, 200, now() + interval '40 minutes', now() + interval '19 minutes'),
  1::smallint, 'minute 19 (62%): stage 1');
select is(public.wallet_bid_team_stage_due(now(), 10000, 2000, 200, now() + interval '40 minutes', now() + interval '20 minutes'),
  2::smallint, 'minute 20 (60%): stage 2');
select is(public.wallet_bid_team_stage_due(now(), 10000, 2000, 200, now() + interval '40 minutes', now() + interval '29 minutes 59 seconds'),
  2::smallint, 'minute 29:59: still stage 2');
select is(public.wallet_bid_team_stage_due(now(), 10000, 2000, 200, now() + interval '40 minutes', now() + interval '30 minutes'),
  3::smallint, 'minute 30 (10 minutes left): stage 3');
-- An odd start - floor: the half is integer division (bidTeamStageDue's
-- Math.trunc). At 1199.7 s the bonus is 6001: under the 6001 line of floor
-- 2001, over the 6000 line of floor 1999.
select is(public.wallet_bid_team_stage_due(now(), 10000, 2001, 200, now() + interval '40 minutes', now() + interval '1199.7 seconds'),
  2::smallint, 'odd difference (floor 2001): the line is 6001, stage 2 at 60.01%');
select is(public.wallet_bid_team_stage_due(now(), 10000, 1999, 200, now() + interval '40 minutes', now() + interval '1199.7 seconds'),
  1::smallint, 'odd difference (floor 1999): the line is 6000, stage 1 at 60.01%');

-- ━━━ Stage 1: once, never twice ━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━

select is(pg_temp.due((select id from b where name = 'start')), '16545:1,26545:1', 'a new bid: stage 1 is owed to both places');
select ok(pg_temp.claim((select id from b where name = 'start'), '00000000-0000-4000-8000-000000016545', 1), 'the first stage-1 claim is taken');
select ok(not pg_temp.claim((select id from b where name = 'start'), '00000000-0000-4000-8000-000000016545', 1),
  'a second caller at the same time gets false (the open claim is held)');
select is(pg_temp.due((select id from b where name = 'start')), '26545:1', 'a held claim is not listed again');
select ok(public.wallet_bid_team_push_done((select id from b where name = 'start'), '00000000-0000-4000-8000-000000016545', 1::smallint, 'sent'),
  'the push is written down as sent');
update public.wallet_bid_team_pushes set claimed_at = now() - interval '1 hour' where bid_id = (select id from b where name = 'start');
select ok(not pg_temp.claim((select id from b where name = 'start'), '00000000-0000-4000-8000-000000016545', 1), 'after sent: never again');
select is(pg_temp.due((select id from b where name = 'start')), '26545:1', 'after sent: not listed for that place');
select ok(not pg_temp.claim((select id from b where name = 'start'), '00000000-0000-4000-8000-000000016545', 2), 'stage 2 is not due at minute 0');
select ok(not pg_temp.claim((select id from b where name = 'start'), '00000000-0000-4000-8000-000000016545', 3), 'stage 3 is not due at minute 0');
select ok(not pg_temp.claim((select id from b where name = 'start'), '00000000-0000-4000-8000-000000036545', 1), 'a place the bid was not sent to: false');

-- ━━━ Three tries at most; no device is terminal ━━━━━━━━━━━━━━━━━━━━━━━━━━

select ok(pg_temp.claim((select id from b where name = 'cap'), '00000000-0000-4000-8000-000000016545', 1)
      and public.wallet_bid_team_push_done((select id from b where name = 'cap'), '00000000-0000-4000-8000-000000016545', 1::smallint, 'released')
      and pg_temp.claim((select id from b where name = 'cap'), '00000000-0000-4000-8000-000000016545', 1)
      and public.wallet_bid_team_push_done((select id from b where name = 'cap'), '00000000-0000-4000-8000-000000016545', 1::smallint, 'released')
      and pg_temp.claim((select id from b where name = 'cap'), '00000000-0000-4000-8000-000000016545', 1)
      and public.wallet_bid_team_push_done((select id from b where name = 'cap'), '00000000-0000-4000-8000-000000016545', 1::smallint, 'released'),
  'three tries, each released (Expo missed)');
select ok(not pg_temp.claim((select id from b where name = 'cap'), '00000000-0000-4000-8000-000000016545', 1), 'a fourth try: false');
select ok(pg_temp.claim((select id from b where name = 'cap'), '00000000-0000-4000-8000-000000026545', 1)
      and public.wallet_bid_team_push_done((select id from b where name = 'cap'), '00000000-0000-4000-8000-000000026545', 1::smallint, 'no_device'),
  'nobody to tell at place two: written no_device');
select is(pg_temp.due((select id from b where name = 'cap')), '', 'out of tries and no_device: nothing listed');
select ok(not pg_temp.claim((select id from b where name = 'cap'), '00000000-0000-4000-8000-000000026545', 1), 'no_device is not retried');

-- ━━━ Stages 2 and 3, and a late tick ━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━

select ok(not pg_temp.claim((select id from b where name = 'm19'), '00000000-0000-4000-8000-000000016545', 2), 'minute 19: stage 2 is not due');
select ok(pg_temp.claim((select id from b where name = 'm20'), '00000000-0000-4000-8000-000000016545', 2), 'minute 20: stage 2 is taken');
select is(pg_temp.due((select id from b where name = 'm20')), '26545:2', 'minute 20: only stage 2 is listed, never a stale stage 1');
select is(
  (select count(*)::int from public.wallet_bid_team_pushes
    where bid_id = (select id from b where name = 'm20') and stage = 1 and outcome = 'skipped_lower_stage' and attempts = 0),
  2, 'the passed-over stage 1 is written skipped_lower_stage for both places');
select ok(not pg_temp.claim((select id from b where name = 'm20'), '00000000-0000-4000-8000-000000026545', 1), 'a skipped stage 1 cannot be claimed');
select ok(not pg_temp.claim((select id from b where name = 'm29'), '00000000-0000-4000-8000-000000016545', 3), 'minute 29: stage 3 is not due');
select ok(pg_temp.claim((select id from b where name = 'm30'), '00000000-0000-4000-8000-000000016545', 3), 'minute 30: stage 3 is taken');
select is(pg_temp.due((select id from b where name = 'late')), '16545:3,26545:3', 'minute 31: stage 3 is owed');

-- ━━━ A bid that is no longer live gets nothing ━━━━━━━━━━━━━━━━━━━━━━━━━━━━

select ok(
  (select bool_and(not pg_temp.claim(b.id, p.place, s.stage))
     from b
     cross join (values ('00000000-0000-4000-8000-000000016545'), ('00000000-0000-4000-8000-000000026545')) p(place)
     cross join generate_series(1, 3) s(stage)
    where b.name in ('accepting', 'accepted', 'cancelled', 'failed', 'expired', 'past')),
  'accepting, accepted, cancelled, failed, expired or past its time: every stage answers false');
select is(
  (select count(*)::int from public.wallet_bid_team_pushes_due(false, 1000) d
    join b on b.id = d.bid_id where b.name in ('accepting', 'accepted', 'cancelled', 'failed', 'expired', 'past')),
  0, 'and the due list holds none of them');
select is(
  (select count(*)::int from public.wallet_bid_team_pushes_due(true, 1000) d join b on b.id = d.bid_id),
  0, 'the live-mode list holds no test-mode bid');
select is(
  (select count(*)::int from public.wallet_bid_team_pushes t join b on b.id = t.bid_id
    where b.name in ('accepting', 'accepted', 'cancelled', 'failed', 'expired', 'past')),
  0, 'and nothing was written for them');

-- ━━━ The cron job, gated off with the flag ━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━

select ok(
  (select active from cron.job where jobname = 'push-bids' and schedule = '* * * * *'),
  'push-bids runs every minute');
select ok(
  (select command like '%internal.cron_http_post(%' and command not like '%net.http_post(%'
          and command like '%/functions/v1/cron-bid-pushes%'
     from cron.job where jobname = 'push-bids'),
  'push-bids calls cron-bid-pushes through internal.cron_http_post');
select ok(
  (select command like '%where (select feature_flags->''bids'' from public.app_config where id = 1) = ''true''::jsonb%'
          and command like '%exists (select 1 from public.wallet_bids where status = ''live'' and expires_at > now())%'
          and command not like '%_due(%'
     from cron.job where jobname = 'push-bids'),
  'push-bids calls out only with the bids flag on and a live bid, never through the due list');

select * from finish();
rollback;
