-- MESITA-7702 — Rewards, the visits card. Pins the lockdown and the three
-- rules that guard unwanted writes: one visit a day per guest per place, a
-- full card counts no more until redeemed, a changed number applies to the
-- next cycle, and the visit as the umbrella. A new day is made by moving the
-- stored days far back, since a test cannot move the clock.
begin;
create extension if not exists pgtap with schema public;
select plan(41);

insert into public.places (id, slug, status, content_status, currency, name) values
  ('00000000-0000-4000-8000-000000017702', 'mesita-7702-a', 'active', 'generating', 'MXN', 'Rewards Place'),
  ('00000000-0000-4000-8000-000000027702', 'mesita-7702-b', 'active', 'generating', 'MXN', 'Other Place');
insert into auth.users (id) values ('00000000-0000-4000-8000-0000000a7702');
insert into public.consumers (id, first_name) values ('00000000-0000-4000-8000-0000000a7702', 'Guest');

-- Long ago, as far as the card knows: the next scan is a new day. A big step,
-- so no moved row ever lands on another's day.
create function pg_temp.new_day(p_membership uuid) returns void language sql as $$
  update public.place_visits v set local_day = v.local_day - 1000
    from public.reward_memberships m where m.id = p_membership and v.place_id = m.place_id and v.consumer_id = m.consumer_id;
  update public.reward_events set local_day = local_day - 1000 where membership_id = p_membership;
  update public.reward_memberships set last_visit_day = last_visit_day - 1000 where id = p_membership;
$$;
create function pg_temp.card() returns public.reward_memberships language sql as $$
  select * from public.reward_memberships
  where place_id = '00000000-0000-4000-8000-000000017702' and consumer_id = '00000000-0000-4000-8000-0000000a7702';
$$;
create function pg_temp.events(p_kind text) returns integer language sql as $$
  select count(*)::integer from public.reward_events
  where place_id = '00000000-0000-4000-8000-000000017702' and kind = p_kind;
$$;

-- ── The lockdown ───────────────────────────────────────────────────────────
select ok(
  (select bool_and(c.relrowsecurity) from pg_class c
     where c.oid in ('public.place_rewards'::regclass, 'public.reward_memberships'::regclass,
                     'public.place_visits'::regclass, 'public.reward_events'::regclass))
    and not exists (select 1 from pg_policies where schemaname = 'public'
                      and tablename in ('place_rewards', 'reward_memberships', 'place_visits', 'reward_events')),
  'the four tables have RLS on and no policy');
select ok(
  not exists (
    select 1 from unnest(array['place_rewards', 'reward_memberships', 'place_visits', 'reward_events']) t,
                  unnest(array['anon', 'authenticated']) r,
                  unnest(array['SELECT', 'INSERT', 'UPDATE', 'DELETE']) p
    where has_table_privilege(r, 'public.' || t, p)),
  'anon and authenticated can neither read nor write them');
select ok(
  not exists (
    select 1 from unnest(array[
      'public.reward_local_day(uuid)', 'public.reward_settings_save(uuid, integer, boolean, text, boolean, uuid)',
      'public.place_visit_touch(uuid, uuid, date)',
      'public.reward_join(uuid, uuid)', 'public.reward_leave(uuid, uuid)', 'public.reward_visit(uuid, uuid)',
      'public.reward_redeem(uuid, uuid)', 'public.reward_place_stats(uuid)']) f,
      unnest(array['anon', 'authenticated']) r
    where has_function_privilege(r, f, 'EXECUTE'))
    and has_function_privilege('service_role', 'public.reward_visit(uuid, uuid)', 'EXECUTE'),
  'only the service role calls the Rewards functions');

-- ── Settings and join ──────────────────────────────────────────────────────
select is(public.reward_join('00000000-0000-4000-8000-000000017702', '00000000-0000-4000-8000-0000000a7702')->>'outcome',
  'off', 'a place with no card set up takes no member');
select is(public.reward_settings_save('00000000-0000-4000-8000-000000017702', 7, true, null, true, null)->>'outcome',
  'bad_number', 'the number is 5, 8 or 10 and nothing else');
select is(public.reward_settings_save('00000000-0000-4000-8000-000000017702', 5, false, null, true, null)->>'outcome',
  'saved', 'the owner saves 5, off');
select is(public.reward_join('00000000-0000-4000-8000-000000017702', '00000000-0000-4000-8000-0000000a7702')->>'outcome',
  'off', 'a card that is off takes no member');
select is(public.reward_settings_save('00000000-0000-4000-8000-000000017702', 5, true, '  ', true, null)->>'outcome',
  'saved', 'the owner turns it on');
select is(public.reward_join('00000000-0000-4000-8000-000000017702', '00000000-0000-4000-8000-0000000a7702')->>'outcome',
  'joined', 'the guest joins');
select is(public.reward_join('00000000-0000-4000-8000-000000017702', '00000000-0000-4000-8000-0000000a7702')->>'outcome',
  'already', 'joining twice makes one card');
select is(pg_temp.events('joined'), 1, 'and one joined event');
select is((pg_temp.card()).visits_to_fill::integer, 5, 'the card takes the place''s number at join');

-- ── Rule 1: one visit a day per guest per place ────────────────────────────
select is(public.reward_visit((pg_temp.card()).id, '00000000-0000-4000-8000-000000017702')->>'outcome',
  'counted', 'the first scan of the day counts');
select is(public.reward_visit((pg_temp.card()).id, '00000000-0000-4000-8000-000000017702')->>'outcome',
  'already_today', 'a second scan the same day counts nothing');
select is((pg_temp.card()).visits::integer, 1, 'the card holds one visit');
select is(pg_temp.events('visit'), 1, 'and one visit event');
select is((select count(*)::integer from public.place_visits where place_id = '00000000-0000-4000-8000-000000017702'), 1,
  'the scan made the day''s visit, and the second scan joined it');
select is(
  (select count(*)::integer from public.reward_events e join public.place_visits v on v.id = e.visit_id
    where e.kind = 'visit' and v.local_day = e.local_day), 1,
  'the visit event is that visit''s reward part');
select throws_ok(
  $$insert into public.reward_events (membership_id, visit_id, place_id, consumer_id, kind, cycle, visits, local_day)
    select c.id, v.id, c.place_id, c.consumer_id, 'visit', 1, 2, c.last_visit_day
    from pg_temp.card() c join public.place_visits v on v.consumer_id = c.consumer_id and v.place_id = c.place_id$$,
  '23505', null, 'the database itself refuses a second visit row for the same day');
select is(public.reward_visit((pg_temp.card()).id, '00000000-0000-4000-8000-000000027702')->>'outcome',
  'not_member', 'a card is scanned only at its own place');

-- ── Rule 3: a changed number applies to the next cycle ─────────────────────
select is(public.reward_settings_save('00000000-0000-4000-8000-000000017702', 8, true, ' A free coffee ', false, null)->>'outcome',
  'saved', 'the owner changes the number to 8 mid-cycle');
select is((pg_temp.card()).visits_to_fill::integer, 5, 'the running card keeps its 5');
select is(
  (select array[reward_line, nearby_notice::text] from public.place_rewards where place_id = '00000000-0000-4000-8000-000000017702'),
  array['A free coffee', 'false'], 'the reward line is trimmed and the nearby notice saved');
select is(public.reward_settings_save('00000000-0000-4000-8000-000000017702', 8, true, repeat('x', 61), false, null)->>'outcome',
  'line_too_long', 'a reward line over 60 characters is refused');

-- Four more days fill the card of 5.
do $$ begin perform pg_temp.new_day((pg_temp.card()).id); end $$;
do $$ begin perform public.reward_visit((pg_temp.card()).id, '00000000-0000-4000-8000-000000017702'); end $$;
do $$ begin perform pg_temp.new_day((pg_temp.card()).id); end $$;
do $$ begin perform public.reward_visit((pg_temp.card()).id, '00000000-0000-4000-8000-000000017702'); end $$;
do $$ begin perform pg_temp.new_day((pg_temp.card()).id); end $$;
do $$ begin perform public.reward_visit((pg_temp.card()).id, '00000000-0000-4000-8000-000000017702'); end $$;
do $$ begin perform pg_temp.new_day((pg_temp.card()).id); end $$;
select is(public.reward_visit((pg_temp.card()).id, '00000000-0000-4000-8000-000000017702')->>'outcome',
  'filled', 'the fifth visit fills the card');
select is(pg_temp.events('full'), 1, 'and writes one full event');

-- ── Rule 2: a full card counts no more visits until redeemed ───────────────
do $$ begin perform pg_temp.new_day((pg_temp.card()).id); end $$;
select is(public.reward_visit((pg_temp.card()).id, '00000000-0000-4000-8000-000000017702')->>'outcome',
  'full', 'a full card refuses a visit, even on a new day');
select is((pg_temp.card()).visits::integer, 5, 'the count stays at 5');
select is(pg_temp.events('visit'), 5, 'and no visit event is written');

select is(public.reward_redeem((pg_temp.card()).id, '00000000-0000-4000-8000-000000027702')->>'outcome',
  'not_member', 'another place cannot redeem it');
select is(public.reward_redeem((pg_temp.card()).id, '00000000-0000-4000-8000-000000017702')->>'outcome',
  'redeemed', 'Given redeems the full card');
select is(
  (select array[visits::integer, visits_to_fill::integer, cycle] from pg_temp.card()),
  array[0, 8, 2], 'the next cycle starts at zero with the new number, 8');
select is(public.reward_redeem((pg_temp.card()).id, '00000000-0000-4000-8000-000000017702')->>'outcome',
  'not_full', 'a card that is not full cannot be redeemed twice');
select is(pg_temp.events('redeemed'), 1, 'one redeemed event');
select is((select count(*)::integer from public.place_visits where place_id = '00000000-0000-4000-8000-000000017702'), 6,
  'Given on a later day is that day''s visit: five days counted and one day given');
select is(
  (select count(*)::integer from public.reward_events where place_id = '00000000-0000-4000-8000-000000017702'
     and (visit_id is not null) <> (kind in ('visit', 'full', 'redeemed'))), 0,
  'visit, full and redeemed name their visit; joined and left name none');
select throws_ok(
  $$insert into public.place_visits (place_id, consumer_id, local_day)
    select place_id, consumer_id, local_day from public.place_visits limit 1$$,
  '23505', null, 'one visit a guest a place a day');

-- ── Leave, and the four numbers ────────────────────────────────────────────
select is(
  public.reward_place_stats('00000000-0000-4000-8000-000000017702'),
  jsonb_build_object('members', 1, 'visits', 5, 'cards_filled', 1, 'rewards_given', 1),
  'the owner reads Members 1, Visits 5, Cards filled 1, Rewards given 1');
select is(public.reward_leave('00000000-0000-4000-8000-000000017702', '00000000-0000-4000-8000-0000000a7702')->>'outcome',
  'left', 'the guest leaves');
select is(public.reward_visit((pg_temp.card()).id, '00000000-0000-4000-8000-000000017702')->>'outcome',
  'left', 'a card that was left counts no visit');
select is(public.reward_join('00000000-0000-4000-8000-000000017702', '00000000-0000-4000-8000-0000000a7702')->>'outcome',
  'rejoined', 'coming back is the same card');

select * from finish();
rollback;
