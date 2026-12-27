-- MESITA-8040 — a visit with a Story counts two stamps. Pins the unwanted
-- writes: no stamp without a counted visit, one Story a visit, one stamp a
-- Story, none after the window, none on a closed cycle, a full card, a card
-- that is off or a guest who left; and the place's Visits count never moves.
begin;
create extension if not exists pgtap with schema public;
select plan(27);

insert into public.places (id, slug, status, content_status, currency, name) values
  ('00000000-0000-4000-8000-000000018040', 'mesita-8040-a', 'active', 'generating', 'MXN', 'Story Place');
insert into auth.users (id) values ('00000000-0000-4000-8000-0000000a8040');
insert into public.consumers (id, first_name) values ('00000000-0000-4000-8000-0000000a8040', 'Guest');

create function pg_temp.card() returns public.reward_memberships language sql as $$
  select * from public.reward_memberships
  where place_id = '00000000-0000-4000-8000-000000018040' and consumer_id = '00000000-0000-4000-8000-0000000a8040';
$$;
create function pg_temp.events(p_kind text) returns integer language sql as $$
  select count(*)::integer from public.reward_events
  where place_id = '00000000-0000-4000-8000-000000018040' and kind = p_kind;
$$;
-- A new day, as far as the card knows, then a scan: answers the visit's id.
-- Only today's rows move, each call to a day of its own, so no moved row
-- lands on another's day.
create function pg_temp.visit() returns uuid language plpgsql as $$
declare
  v_id uuid := (pg_temp.card()).id;
  v_today date := public.reward_local_day('00000000-0000-4000-8000-000000018040');
  v_back integer := 1000 * (1 + (select count(*)::integer from public.place_visits
                                   where place_id = '00000000-0000-4000-8000-000000018040'));
begin
  update public.place_visits set local_day = local_day - v_back
    where place_id = '00000000-0000-4000-8000-000000018040' and local_day >= v_today;
  update public.reward_events set local_day = local_day - v_back
    where membership_id = v_id and local_day >= v_today;
  update public.reward_memberships set last_visit_day = last_visit_day - v_back
    where id = v_id and last_visit_day >= v_today;
  return (public.reward_visit(v_id, '00000000-0000-4000-8000-000000018040')->>'visit_id')::uuid;
end;
$$;
create temp table seen (n integer primary key, id uuid);

select ok(
  not has_function_privilege('anon', 'public.reward_story(uuid, text, integer)', 'EXECUTE')
    and not has_function_privilege('authenticated', 'public.reward_story(uuid, text, integer)', 'EXECUTE')
    and has_function_privilege('service_role', 'public.reward_story(uuid, text, integer)', 'EXECUTE'),
  'only the service role runs reward_story');

select is(public.reward_settings_save('00000000-0000-4000-8000-000000018040', 7, true, null, true, null)->>'outcome', 'saved', 'a card of 7');
select is(public.reward_join('00000000-0000-4000-8000-000000018040', '00000000-0000-4000-8000-0000000a8040')->>'outcome', 'joined', 'the guest joins');
insert into seen values (1, pg_temp.visit());

-- ── No stamp without a counted visit ───────────────────────────────────────
select is(public.reward_story('00000000-0000-4000-8000-0000000b8040', 'story-0', 24)->>'outcome', 'no_visit', 'a Story with no visit gives nothing');
select is(public.reward_story((select id from seen where n = 1), '  ', 24)->>'outcome', 'bad_request', 'a Story with no name gives nothing');
select is(public.reward_story((select id from seen where n = 1), 'story-1', 0)->>'outcome', 'bad_request', 'and so does no window');
select is((pg_temp.card()).visits::integer, 1, 'the card still holds its one visit');

-- ── The second stamp ───────────────────────────────────────────────────────
select is(public.reward_story((select id from seen where n = 1), 'story-1', 24)->>'outcome', 'stamped', 'a checked Story stamps the visit a second time');
select is((pg_temp.card()).visits::integer, 2, 'the card holds two');
select is((public.reward_place_stats('00000000-0000-4000-8000-000000018040')->>'visits')::integer, 1, 'the place still counts one visit');
select is(public.reward_story((select id from seen where n = 1), 'story-1', 24)->>'outcome', 'already_stamped', 'the same Story again writes nothing');
select is(public.reward_story((select id from seen where n = 1), 'story-2', 24)->>'outcome', 'already_stamped', 'a second Story for the same visit writes nothing');
select is((pg_temp.card()).visits::integer, 2, 'the card still holds two');
select is(pg_temp.events('story'), 1, 'and one story row');

-- ── The window ─────────────────────────────────────────────────────────────
insert into seen values (2, pg_temp.visit());
update public.reward_events set created_at = now() - interval '25 hours' where visit_id = (select id from seen where n = 2);
select is(public.reward_story((select id from seen where n = 2), 'story-3', 24)->>'outcome', 'too_late', 'a Story after the window gives nothing');
select is(public.reward_story((select id from seen where n = 2), 'story-1', 1000)->>'outcome', 'already_stamped', 'a Story that stamped one visit stamps no other');
select is((pg_temp.card()).visits::integer, 3, 'the card holds three: two visits and one Story');

-- ── A Story can fill the card ──────────────────────────────────────────────
do $$ begin perform pg_temp.visit(); perform pg_temp.visit(); end $$;
insert into seen values (3, pg_temp.visit());
select is(public.reward_story((select id from seen where n = 3), 'story-4', 24)->>'outcome', 'filled', 'the Story that reaches the number fills the card');
select ok((pg_temp.card()).full_at is not null and pg_temp.events('full') = 1, 'the card is full, with one full row');
select is(public.reward_story((select id from seen where n = 2), 'story-5', 1000)->>'outcome', 'full', 'a full card takes no Story');

-- ── A closed cycle ─────────────────────────────────────────────────────────
select is(public.reward_redeem((pg_temp.card()).id, '00000000-0000-4000-8000-000000018040')->>'outcome', 'redeemed', 'the reward is given');
select is(public.reward_story((select id from seen where n = 2), 'story-5', 1000)->>'outcome', 'cycle_closed', 'a Story for a visit of the closed card gives nothing');
select is((pg_temp.card()).visits::integer, 0, 'the new card starts at zero');

-- ── A guest who left, a card that is off ───────────────────────────────────
insert into seen values (4, pg_temp.visit());
select is(public.reward_leave('00000000-0000-4000-8000-000000018040', '00000000-0000-4000-8000-0000000a8040')->>'outcome', 'left', 'the guest leaves');
select is(public.reward_story((select id from seen where n = 4), 'story-6', 24)->>'outcome', 'left', 'a guest who left gets no Story stamp');
select is(public.reward_join('00000000-0000-4000-8000-000000018040', '00000000-0000-4000-8000-0000000a8040')->>'outcome', 'rejoined', 'and comes back');
update public.place_rewards set enabled = false where place_id = '00000000-0000-4000-8000-000000018040';
select is(public.reward_story((select id from seen where n = 4), 'story-6', 24)->>'outcome', 'off', 'a card that is off takes no Story');

select * from finish();
rollback;
