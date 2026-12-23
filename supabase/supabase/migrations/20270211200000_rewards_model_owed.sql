-- MESITA-7730 (parent MESITA-7701) — Rewards: the model's faults, fixed before
-- any screen is built on it. Rewards is off, so no guest has met them.
--
--   1. A full card answers `full` before anything else, so staff can give what
--      is owed while the place's card is off, the place is closed or the guest
--      left. reward_visit used to answer `off` or `left` first.
--   2. Given marks the day, so a reload after it never counts visit 1 of the
--      new card. The day never goes back, even if the place's timezone moves.
--   3. Given takes the cycle the staff saw. The browser that gave it, asking
--      again after a lost answer, hears `redeemed`; any other hears
--      `already_given`, so one reward is not handed over twice.
--   4. An archived or closed place takes no member and counts no visit.
--   5. A visit and a Given keep scanner_id, a random number the scanning
--      browser holds: the only trace of a guest who scans their own card.
--   6. A save carrying an old stamp answers `stale` and writes nothing.
--   7. The staff doors' two limits, and the search_path form the weekly
--      audit asks for (MESITA-6202).
--
-- The functions that gain an argument are dropped and created again, never
-- overloaded: two of one name would make the old call ambiguous. Every new
-- argument defaults to null, so the doors already live keep working by name.
--
-- Rollback: create the three functions again from 20270211170000. The column,
-- the index and the limit rows can stay.

alter table public.reward_events add column scanner_id uuid;
comment on column public.reward_events.scanner_id is
  'MESITA-7730: on a visit or redeemed row, the random number the scanning browser keeps for itself. Null when it sent none. A hint and never a proof: it names no person, and a browser can lose or change it.';

-- One reward a cycle, held by the database as well as by the card's lock.
create unique index reward_events_one_given_a_cycle
  on public.reward_events (membership_id, cycle)
  where kind = 'redeemed';

-- ── Is this place's card running? ──────────────────────────────────────────

create function public.reward_place_open(p_place_id uuid)
returns boolean
language sql
stable
security definer
set search_path = pg_catalog, public, pg_temp
as $$
  select exists (
    select 1 from public.place_rewards r join public.places p on p.id = r.place_id
    where r.place_id = p_place_id and r.enabled and p.status is distinct from 'archived' and p.closed_at is null
  );
$$;
comment on function public.reward_place_open(uuid) is
  'MESITA-7730: whether a place''s Rewards card is running: the owner''s switch is on and the place is neither archived nor closed by Mesita. A place that is only hidden still runs.';

-- ── The owner's settings ───────────────────────────────────────────────────

drop function public.reward_settings_save(uuid, integer, boolean, text, boolean, uuid);
create function public.reward_settings_save(
  p_place_id uuid,
  p_visits_to_fill integer,
  p_enabled boolean,
  p_reward_line text,
  p_nearby_notice boolean,
  p_by uuid,
  p_expect_updated_at timestamptz default null
)
returns jsonb
language plpgsql
security definer
set search_path = pg_catalog, public, pg_temp
as $$
declare
  v_row public.place_rewards;
  v_line text := nullif(btrim(coalesce(p_reward_line, '')), '');
begin
  if p_visits_to_fill is null or p_visits_to_fill not in (5, 8, 10) then
    return jsonb_build_object('outcome', 'bad_number');
  end if;
  if p_enabled is null or p_nearby_notice is null then
    return jsonb_build_object('outcome', 'bad_switch');
  end if;
  if char_length(v_line) > 60 then
    return jsonb_build_object('outcome', 'line_too_long');
  end if;
  if not exists (select 1 from public.places where id = p_place_id) then
    return jsonb_build_object('outcome', 'no_place');
  end if;
  -- Only this row moves. A card that is running keeps its own target.
  if p_expect_updated_at is not null then
    -- The stamp is compared by the update itself, so two saves cannot both pass.
    update public.place_rewards r
      set visits_to_fill = p_visits_to_fill,
          enabled = p_enabled,
          reward_line = v_line,
          nearby_notice = p_nearby_notice,
          updated_at = clock_timestamp(),
          updated_by = p_by
      where r.place_id = p_place_id and r.updated_at = p_expect_updated_at
      returning r.* into v_row;
    if not found then
      return jsonb_build_object('outcome', 'stale');
    end if;
  else
    insert into public.place_rewards as r (place_id, visits_to_fill, enabled, reward_line, nearby_notice, updated_at, updated_by)
    values (p_place_id, p_visits_to_fill, p_enabled, v_line, p_nearby_notice, clock_timestamp(), p_by)
    on conflict (place_id) do update
      set visits_to_fill = excluded.visits_to_fill,
          enabled = excluded.enabled,
          reward_line = excluded.reward_line,
          nearby_notice = excluded.nearby_notice,
          updated_at = excluded.updated_at,
          updated_by = excluded.updated_by
    returning r.* into v_row;
  end if;
  return jsonb_build_object('outcome', 'saved', 'visits_to_fill', v_row.visits_to_fill, 'enabled', v_row.enabled,
    'reward_line', v_row.reward_line, 'nearby_notice', v_row.nearby_notice, 'updated_at', v_row.updated_at);
end;
$$;
comment on function public.reward_settings_save(uuid, integer, boolean, text, boolean, uuid, timestamptz) is
  'MESITA-7702, MESITA-7730: saves a place''s Rewards number (5, 8 or 10), its switch, the optional line that names the reward (blank is none) and the nearby notice. Given p_expect_updated_at, saves only while the row still carries it; without one the last save wins. Touches no membership: a changed number applies to each card''s next cycle. Outcomes: saved (with updated_at), stale, bad_number, bad_switch, line_too_long, no_place.';

-- ── Join ───────────────────────────────────────────────────────────────────

create or replace function public.reward_join(p_place_id uuid, p_consumer_id uuid)
returns jsonb
language plpgsql
security definer
set search_path = pg_catalog, public, pg_temp
as $$
declare
  v_to_fill smallint;
  v_m public.reward_memberships;
  v_new boolean := false;
begin
  if public.reward_place_open(p_place_id) then
    select visits_to_fill into v_to_fill from public.place_rewards where place_id = p_place_id;
  elsif not exists (
    -- A full card is owed, so its guest can take it back from a place whose card is off.
    select 1 from public.reward_memberships
    where place_id = p_place_id and consumer_id = p_consumer_id and full_at is not null
  ) then
    return jsonb_build_object('outcome', 'off');
  end if;
  if not exists (select 1 from public.consumers where id = p_consumer_id and deleted_at is null) then
    return jsonb_build_object('outcome', 'no_guest');
  end if;

  if v_to_fill is not null then
    insert into public.reward_memberships (place_id, consumer_id, visits_to_fill)
    values (p_place_id, p_consumer_id, v_to_fill)
    on conflict (place_id, consumer_id) do nothing
    returning * into v_m;
    v_new := found;
  end if;
  if not v_new then
    select * into v_m from public.reward_memberships
      where place_id = p_place_id and consumer_id = p_consumer_id
      for update;
    -- Given in the moment between the check above and this lock: no longer owed.
    if v_to_fill is null and (not found or v_m.full_at is null) then
      return jsonb_build_object('outcome', 'off');
    end if;
    if v_m.left_at is null then
      return jsonb_build_object('outcome', 'already', 'membership_id', v_m.id,
        'visits', v_m.visits, 'visits_to_fill', v_m.visits_to_fill, 'cycle', v_m.cycle);
    end if;
    -- Coming back: the same card, with the count it had.
    update public.reward_memberships set left_at = null, updated_at = now() where id = v_m.id
      returning * into v_m;
  end if;

  insert into public.reward_events (membership_id, place_id, consumer_id, kind, cycle, visits, local_day)
  values (v_m.id, v_m.place_id, v_m.consumer_id, 'joined', v_m.cycle, v_m.visits, public.reward_local_day(v_m.place_id));

  return jsonb_build_object('outcome', case when v_new then 'joined' else 'rejoined' end, 'membership_id', v_m.id,
    'visits', v_m.visits, 'visits_to_fill', v_m.visits_to_fill, 'cycle', v_m.cycle);
end;
$$;
comment on function public.reward_join(uuid, uuid) is
  'MESITA-7702, MESITA-7730: a guest takes a place''s Rewards card. The card''s target is the place''s number now. A guest who left comes back to the same card and count; one who left with a full card can come back even while the place''s card is off, because it is owed. Outcomes: joined, rejoined, already, off (the place has no card running), no_guest.';

-- ── The scan: a visit ──────────────────────────────────────────────────────

drop function public.reward_visit(uuid, uuid);
create function public.reward_visit(p_membership_id uuid, p_place_id uuid, p_scanner_id uuid default null)
returns jsonb
language plpgsql
security definer
set search_path = pg_catalog, public, pg_temp
as $$
declare
  v_m public.reward_memberships;
  v_day date;
  v_visits smallint;
  v_full boolean;
  v_visit uuid;
begin
  select * into v_m from public.reward_memberships
    where id = p_membership_id and place_id = p_place_id
    for update;
  if not found then
    return jsonb_build_object('outcome', 'not_member');
  end if;
  -- Rule 2: a full card counts nothing until it is redeemed. First, because
  -- it is owed whatever happened since to the place's card or to the guest's.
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
  -- Rule 1: one visit a day, on the place's calendar.
  v_day := public.reward_local_day(v_m.place_id);
  if v_m.last_visit_day is not null and v_m.last_visit_day >= v_day then
    return jsonb_build_object('outcome', 'already_today', 'membership_id', v_m.id,
      'visits', v_m.visits, 'visits_to_fill', v_m.visits_to_fill, 'cycle', v_m.cycle);
  end if;

  v_visits := v_m.visits + 1;
  v_full := v_visits = v_m.visits_to_fill;
  v_visit := public.place_visit_touch(v_m.place_id, v_m.consumer_id, v_day);
  update public.reward_memberships
    set visits = v_visits,
        last_visit_day = v_day,
        full_at = case when v_full then now() else null end,
        updated_at = now()
    where id = v_m.id;
  insert into public.reward_events (membership_id, visit_id, place_id, consumer_id, kind, cycle, visits, local_day, scanner_id)
  values (v_m.id, v_visit, v_m.place_id, v_m.consumer_id, 'visit', v_m.cycle, v_visits, v_day, p_scanner_id);
  if v_full then
    insert into public.reward_events (membership_id, visit_id, place_id, consumer_id, kind, cycle, visits, local_day)
    values (v_m.id, v_visit, v_m.place_id, v_m.consumer_id, 'full', v_m.cycle, v_visits, v_day);
  end if;

  return jsonb_build_object('outcome', case when v_full then 'filled' else 'counted' end, 'membership_id', v_m.id,
    'visit_id', v_visit, 'visits', v_visits, 'visits_to_fill', v_m.visits_to_fill, 'cycle', v_m.cycle);
end;
$$;
comment on function public.reward_visit(uuid, uuid, uuid) is
  'MESITA-7702, MESITA-7730: the scan. Counts one visit on a guest''s card at this place, at most one per calendar day of the place, and none on a full card, which answers full before anything else. Keeps the scanning browser''s p_scanner_id on the visit; null still counts. The visit that fills the card also writes the full event. Outcomes, in the order they are checked: not_member, full, off, left, already_today, then counted or filled.';

-- ── Given: redeem a full card ──────────────────────────────────────────────

drop function public.reward_redeem(uuid, uuid);
create function public.reward_redeem(
  p_membership_id uuid,
  p_place_id uuid,
  p_cycle integer default null,
  p_scanner_id uuid default null
)
returns jsonb
language plpgsql
security definer
set search_path = pg_catalog, public, pg_temp
as $$
declare
  v_m public.reward_memberships;
  v_given public.reward_events;
  v_next smallint;
  v_day date;
begin
  select * into v_m from public.reward_memberships
    where id = p_membership_id and place_id = p_place_id
    for update;
  if not found then
    return jsonb_build_object('outcome', 'not_member');
  end if;

  -- The cycle just closed: this reward was given. The browser that gave it is
  -- asking again after a lost answer; any other must not give it twice.
  if p_cycle = v_m.cycle - 1 then
    select * into v_given from public.reward_events
      where membership_id = v_m.id and kind = 'redeemed' and cycle = p_cycle
      order by id desc limit 1;
    if found then
      return jsonb_build_object(
        'outcome', case when p_scanner_id is not null and v_given.scanner_id = p_scanner_id then 'redeemed' else 'already_given' end,
        'given_at', v_given.created_at, 'membership_id', v_m.id,
        'visits', v_m.visits, 'visits_to_fill', v_m.visits_to_fill, 'cycle', v_m.cycle);
    end if;
  end if;
  if v_m.full_at is null or (p_cycle is not null and p_cycle <> v_m.cycle) then
    return jsonb_build_object('outcome', 'not_full', 'membership_id', v_m.id,
      'visits', v_m.visits, 'visits_to_fill', v_m.visits_to_fill, 'cycle', v_m.cycle);
  end if;

  -- Given on the day the card filled joins that day's visit; on a later day
  -- it is that day's visit, with a reward part and no new count.
  v_day := greatest(v_m.last_visit_day, public.reward_local_day(v_m.place_id));
  insert into public.reward_events (membership_id, visit_id, place_id, consumer_id, kind, cycle, visits, local_day, scanner_id)
  values (v_m.id, public.place_visit_touch(v_m.place_id, v_m.consumer_id, v_day), v_m.place_id, v_m.consumer_id,
          'redeemed', v_m.cycle, v_m.visits, v_day, p_scanner_id)
  returning * into v_given;

  -- Rule 3: the next cycle takes the place's number as it is now. The day is
  -- spent: visit 1 of the new card is another day.
  select r.visits_to_fill into v_next from public.place_rewards r where r.place_id = v_m.place_id;
  update public.reward_memberships
    set visits = 0,
        visits_to_fill = coalesce(v_next, v_m.visits_to_fill),
        cycle = v_m.cycle + 1,
        last_visit_day = v_day,
        full_at = null,
        updated_at = now()
    where id = v_m.id
    returning * into v_m;

  return jsonb_build_object('outcome', 'redeemed', 'given_at', v_given.created_at, 'membership_id', v_m.id,
    'visits', v_m.visits, 'visits_to_fill', v_m.visits_to_fill, 'cycle', v_m.cycle);
end;
$$;
comment on function public.reward_redeem(uuid, uuid, integer, uuid) is
  'MESITA-7702, MESITA-7730: Given. Marks a full card redeemed and starts its next cycle at zero, with the place''s number as it is now. p_cycle is the cycle the staff saw: the current one redeems; the one just closed writes nothing and answers redeemed to the same p_scanner_id (a retry) and already_given with given_at to any other; anything else is not_full. Without p_cycle a full card redeems. The day is marked, so the new cycle''s first visit is another day. Works while the place''s card is off or the guest has left: what was earned is owed. Outcomes: redeemed, already_given, not_full, not_member.';

-- ── search_path, as the audit asks (MESITA-6202) ───────────────────────────

alter function public.reward_local_day(uuid) set search_path = pg_catalog, public, pg_temp;
alter function public.place_visit_touch(uuid, uuid, date) set search_path = pg_catalog, public, pg_temp;
alter function public.reward_leave(uuid, uuid) set search_path = pg_catalog, public, pg_temp;
alter function public.reward_place_stats(uuid) set search_path = pg_catalog, public, pg_temp;

-- ── Grants: the service role only ──────────────────────────────────────────

revoke all on function public.reward_place_open(uuid) from public, anon, authenticated;
revoke all on function public.reward_settings_save(uuid, integer, boolean, text, boolean, uuid, timestamptz) from public, anon, authenticated;
revoke all on function public.reward_visit(uuid, uuid, uuid) from public, anon, authenticated;
revoke all on function public.reward_redeem(uuid, uuid, integer, uuid) from public, anon, authenticated;
grant execute on function public.reward_place_open(uuid) to service_role;
grant execute on function public.reward_settings_save(uuid, integer, boolean, text, boolean, uuid, timestamptz) to service_role;
grant execute on function public.reward_visit(uuid, uuid, uuid) to service_role;
grant execute on function public.reward_redeem(uuid, uuid, integer, uuid) to service_role;

-- ── The staff doors' limits ────────────────────────────────────────────────

-- Per card, and generous: one visit a day is the real bound. Given has its
-- own, so a run of scans never blocks it. None per address: phones on one
-- carrier share an address, so it would refuse honest places.
insert into public.app_limits (key, max, window_seconds) values
  ('reward_scans_per_card_hour', 30, 3600),
  ('reward_gives_per_card_hour', 30, 3600)
on conflict (key) do nothing;
