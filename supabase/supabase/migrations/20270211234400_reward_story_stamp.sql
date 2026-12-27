-- MESITA-8040 — A visit with an Instagram Story counts two stamps (Pato,
-- 2026-12-26). The Story adds a second stamp to a visit that was already
-- counted. There is one card and one kind of stamp, and a Story with no visit
-- gives nothing. This is the rule alone: nothing calls reward_story until
-- Story checking is rebuilt, and no screen offers it.

alter table public.reward_events drop constraint reward_events_kind_check;
alter table public.reward_events add constraint reward_events_kind_check
  check (kind in ('joined', 'visit', 'story', 'full', 'redeemed', 'left'));

alter table public.reward_events drop constraint reward_events_visit_part;
alter table public.reward_events add constraint reward_events_visit_part
  check ((visit_id is not null) = (kind in ('visit', 'story', 'full', 'redeemed')));

alter table public.reward_events add column story_ref text;
comment on column public.reward_events.story_ref is
  'MESITA-8040: the Instagram Story that gave this stamp, as its checker names it. Set on story rows and on no other.';
alter table public.reward_events add constraint reward_events_story_ref_part
  check ((story_ref is not null) = (kind = 'story'));

-- Held by the database: a visit takes one Story, and a Story stamps once.
create unique index reward_events_one_story_a_visit
  on public.reward_events (visit_id)
  where kind = 'story';
create unique index reward_events_story_once
  on public.reward_events (story_ref)
  where kind = 'story';

comment on table public.reward_events is
  'MESITA-7702, MESITA-8040: everything that happened to a Rewards card, append-only: joined, visit, story, full, redeemed, left. visits is the count after the event, cycle the cycle it happened in, local_day the place''s calendar day. visit, story, full and redeemed name their visit; a story row is the second stamp of the visit it names.';

create function public.reward_story(p_visit_id uuid, p_story_ref text, p_window_hours integer)
returns jsonb
language plpgsql
security definer
set search_path = pg_catalog, public, pg_temp
as $$
declare
  v_e public.reward_events;
  v_m public.reward_memberships;
  v_ref text := nullif(btrim(coalesce(p_story_ref, '')), '');
  v_visits smallint;
  v_full boolean;
begin
  if p_visit_id is null or v_ref is null or p_window_hours is null or p_window_hours < 1 then
    return jsonb_build_object('outcome', 'bad_request');
  end if;
  -- No Story stamp without a counted visit.
  select * into v_e from public.reward_events
    where visit_id = p_visit_id and kind = 'visit'
    order by id desc limit 1;
  if not found then
    return jsonb_build_object('outcome', 'no_visit');
  end if;
  select * into v_m from public.reward_memberships where id = v_e.membership_id for update;

  -- First, so a second call for the same Story or the same visit is a quiet
  -- repeat whatever happened to the card since.
  if exists (select 1 from public.reward_events
               where kind = 'story' and (visit_id = p_visit_id or story_ref = v_ref)) then
    return jsonb_build_object('outcome', 'already_stamped', 'membership_id', v_m.id,
      'visits', v_m.visits, 'visits_to_fill', v_m.visits_to_fill, 'cycle', v_m.cycle);
  end if;
  -- The reward of that visit's card was given: the visit is of a closed cycle.
  if v_m.cycle <> v_e.cycle then
    return jsonb_build_object('outcome', 'cycle_closed');
  end if;
  if v_m.full_at is not null then
    return jsonb_build_object('outcome', 'full', 'membership_id', v_m.id,
      'visits', v_m.visits, 'visits_to_fill', v_m.visits_to_fill, 'cycle', v_m.cycle);
  end if;
  if not public.reward_place_open(v_m.place_id) then
    return jsonb_build_object('outcome', 'off');
  end if;
  if v_m.left_at is not null then
    return jsonb_build_object('outcome', 'left');
  end if;
  if v_e.created_at + make_interval(hours => p_window_hours) < now() then
    return jsonb_build_object('outcome', 'too_late');
  end if;

  v_visits := v_m.visits + 1;
  v_full := v_visits = v_m.visits_to_fill;
  update public.reward_memberships
    set visits = v_visits,
        full_at = case when v_full then now() else null end,
        updated_at = now()
    where id = v_m.id;
  insert into public.reward_events (membership_id, visit_id, place_id, consumer_id, kind, cycle, visits, local_day, story_ref)
  values (v_m.id, p_visit_id, v_m.place_id, v_m.consumer_id, 'story', v_m.cycle, v_visits, v_e.local_day, v_ref);
  if v_full then
    insert into public.reward_events (membership_id, visit_id, place_id, consumer_id, kind, cycle, visits, local_day)
    values (v_m.id, p_visit_id, v_m.place_id, v_m.consumer_id, 'full', v_m.cycle, v_visits, v_e.local_day);
  end if;

  return jsonb_build_object('outcome', case when v_full then 'filled' else 'stamped' end, 'membership_id', v_m.id,
    'visit_id', p_visit_id, 'visits', v_visits, 'visits_to_fill', v_m.visits_to_fill, 'cycle', v_m.cycle);
end;
$$;
comment on function public.reward_story(uuid, text, integer) is
  'MESITA-8040: a checked Instagram Story adds a second stamp to the visit it followed. One Story a visit, one stamp a Story, within p_window_hours of the visit''s stamp, on the card''s open cycle only. The place''s Visits count does not change: the row''s kind is story. Outcomes: stamped, filled, already_stamped, no_visit, cycle_closed, full, off, left, too_late, bad_request.';

revoke all on function public.reward_story(uuid, text, integer) from public, anon, authenticated;
grant execute on function public.reward_story(uuid, text, integer) to service_role;
