-- MESITA-7702 (parent MESITA-7701) — Rewards, the visits card: the model.
--
-- Pato, 2026-12-22: a free visits card a place gives its guests. The owner
-- sets one number, how many visits fill the card (5, 8 or 10). Rewards names
-- no gift: the place gives what it wants when the card is full.
--
-- Four tables, all EF-only (RLS on, no policy, nothing granted to a client):
--   place_rewards        one row a place: the number, an optional line that
--                        names the reward, the nearby notice, and on or off.
--   reward_memberships   one row a guest a place: this cycle's count and
--                        target, the cycle, joined, left.
--   place_visits         the umbrella: one row a guest a place a day, "this
--                        guest came and was scanned". A visit has up to two
--                        parts. Its reward part is the reward_events rows
--                        that name it. Its bill part is the guest's pay_bills
--                        at that place that day, joined at read time, so no
--                        money table changes (Pato, 2026-12-22: reward alone,
--                        money alone or both are one row shape).
--   reward_events        append-only: joined, visit, full, redeemed, left.
--
-- The rules live here, one function each, so no door can skip them:
--   1. One visit a day per guest per place, counted on the place's own
--      calendar day. Held twice: reward_visit checks it, and a unique index
--      on (membership, local day) refuses two scans that race.
--   2. A full card counts no more visits until it is redeemed.
--   3. A changed number applies to the next cycle: a membership carries its
--      own target, copied from the place at join and again at each redeem.
--
-- Nothing reads the Rewards capability here (app_config.capabilities_config,
-- MESITA-7700): every Edge Function door does, before it calls these.
--
-- Additive: four new tables and eight new functions. Rollback: drop the
-- functions, then reward_events, place_visits, reward_memberships,
-- place_rewards.

-- ── Tables ─────────────────────────────────────────────────────────────────

create table public.place_rewards (
  place_id uuid primary key references public.places (id) on delete cascade,
  visits_to_fill smallint not null default 5 check (visits_to_fill in (5, 8, 10)),
  reward_line text check (reward_line is null or (reward_line = btrim(reward_line) and char_length(reward_line) between 1 and 60)),
  nearby_notice boolean not null default true,
  enabled boolean not null default false,
  created_at timestamptz not null default now(),
  updated_at timestamptz not null default now(),
  updated_by uuid
);

comment on table public.place_rewards is
  'MESITA-7702: a place''s Rewards card. visits_to_fill is how many visits fill it (5, 8 or 10); enabled is the place''s own switch. No row = the place never set a card up. EF-only.';
comment on column public.place_rewards.reward_line is
  'MESITA-7702: an optional line that names the reward, at most 60 characters. Null by default: the card then names none and the place gives what it wants.';
comment on column public.place_rewards.nearby_notice is
  'MESITA-7702: whether the wallet pass shows on the lock screen near the place. On by default. There is no "how often": a wallet notifies only when the card really changed.';
comment on column public.place_rewards.visits_to_fill is
  'MESITA-7702: the number a NEW cycle takes. A card already running keeps its own target (reward_memberships.visits_to_fill) until it is redeemed.';

create table public.reward_memberships (
  id uuid primary key default gen_random_uuid(),
  place_id uuid not null references public.places (id) on delete cascade,
  consumer_id uuid not null references public.consumers (id) on delete cascade,
  visits smallint not null default 0,
  visits_to_fill smallint not null check (visits_to_fill in (5, 8, 10)),
  cycle integer not null default 1 check (cycle >= 1),
  last_visit_day date,
  full_at timestamptz,
  code_epoch integer not null default 0 check (code_epoch >= 0),
  joined_at timestamptz not null default now(),
  left_at timestamptz,
  updated_at timestamptz not null default now(),
  constraint reward_memberships_one_per_guest unique (place_id, consumer_id),
  constraint reward_memberships_visits_in_range check (visits >= 0 and visits <= visits_to_fill),
  constraint reward_memberships_full_matches check ((full_at is not null) = (visits = visits_to_fill))
);

comment on table public.reward_memberships is
  'MESITA-7702: one guest''s Rewards card at one place. visits of visits_to_fill in this cycle; full_at is set while the card is full and waits to be redeemed; left_at is set while the guest has left (the row and its count stay). EF-only.';
comment on column public.reward_memberships.visits_to_fill is
  'MESITA-7702: this cycle''s target, copied from place_rewards at join and at each redeem. The owner changing the number never moves it mid-cycle.';
comment on column public.reward_memberships.last_visit_day is
  'MESITA-7702: the place''s calendar day of the last counted visit. One visit a day.';
comment on column public.reward_memberships.code_epoch is
  'MESITA-7702: the card code''s epoch. The code on the card carries the epoch it was made at and works only while it equals this; adding one voids every older code of this card.';

create index reward_memberships_consumer_idx on public.reward_memberships (consumer_id);

create table public.place_visits (
  id uuid primary key default gen_random_uuid(),
  place_id uuid not null references public.places (id) on delete cascade,
  consumer_id uuid not null references public.consumers (id) on delete cascade,
  local_day date not null,
  created_at timestamptz not null default now(),
  constraint place_visits_one_a_day unique (place_id, consumer_id, local_day)
);

comment on table public.place_visits is
  'MESITA-7702: a visit, the umbrella: this guest came to this place on this calendar day of the place and was scanned. One row a guest a place a day; a second scan joins it. Its reward part is the reward_events rows with this visit_id (a visit counted, a full card redeemed). Its bill part is the guest''s pay_bills at this place on this day, joined at read time: nothing in the money tables points here. Today only a Rewards scan writes a row; a bill with no scan row is still a visit, read from pay_bills alone. EF-only.';

create index place_visits_place_day_idx on public.place_visits (place_id, local_day desc);
create index place_visits_consumer_idx on public.place_visits (consumer_id);

create table public.reward_events (
  id bigint generated always as identity primary key,
  membership_id uuid not null references public.reward_memberships (id) on delete cascade,
  visit_id uuid references public.place_visits (id) on delete cascade,
  place_id uuid not null references public.places (id) on delete cascade,
  consumer_id uuid not null references public.consumers (id) on delete cascade,
  kind text not null check (kind in ('joined', 'visit', 'full', 'redeemed', 'left')),
  cycle integer not null check (cycle >= 1),
  visits smallint not null check (visits >= 0),
  local_day date not null,
  created_at timestamptz not null default now(),
  constraint reward_events_visit_part check ((visit_id is not null) = (kind in ('visit', 'full', 'redeemed')))
);

comment on table public.reward_events is
  'MESITA-7702: everything that happened to a Rewards card, append-only: joined, visit, full, redeemed, left. visits is the count after the event, cycle the cycle it happened in, local_day the place''s calendar day. A visit, full or redeemed row is the reward part of a visit and names it in visit_id; joined and left name none. The owner''s four numbers are counts of these rows. EF-only.';

-- Rule 1, held by the database: two scans that race cannot both count.
create unique index reward_events_one_visit_a_day
  on public.reward_events (membership_id, local_day)
  where kind = 'visit';

create index reward_events_place_kind_idx on public.reward_events (place_id, kind, created_at desc);

alter table public.place_rewards enable row level security;
alter table public.reward_memberships enable row level security;
alter table public.place_visits enable row level security;
alter table public.reward_events enable row level security;

revoke all on table public.place_rewards from public, anon, authenticated;
revoke all on table public.reward_memberships from public, anon, authenticated;
revoke all on table public.place_visits from public, anon, authenticated;
revoke all on table public.reward_events from public, anon, authenticated;
grant all on table public.place_rewards to service_role;
grant all on table public.reward_memberships to service_role;
grant all on table public.place_visits to service_role;
grant all on table public.reward_events to service_role;

-- ── The place's calendar day ───────────────────────────────────────────────

create or replace function public.reward_local_day(p_place_id uuid)
returns date
language plpgsql
stable
security definer
set search_path = public
as $$
declare
  v_tz text;
begin
  select nullif(btrim(p.timezone), '') into v_tz from public.places p where p.id = p_place_id;
  begin
    return (now() at time zone coalesce(v_tz, 'America/Mexico_City'))::date;
  exception when invalid_parameter_value then
    return (now() at time zone 'America/Mexico_City')::date;
  end;
end;
$$;

comment on function public.reward_local_day(uuid) is
  'MESITA-7702: today on the place''s own calendar (places.timezone, else Mexico City). The day Rewards counts one visit in.';

-- ── The visit, the umbrella ────────────────────────────────────────────────

create or replace function public.place_visit_touch(p_place_id uuid, p_consumer_id uuid, p_day date)
returns uuid
language plpgsql
security definer
set search_path = public
as $$
declare
  v_id uuid;
begin
  insert into public.place_visits as v (place_id, consumer_id, local_day)
  values (p_place_id, p_consumer_id, p_day)
  on conflict (place_id, consumer_id, local_day) do update set local_day = v.local_day
  returning v.id into v_id;
  return v_id;
end;
$$;

comment on function public.place_visit_touch(uuid, uuid, date) is
  'MESITA-7702: the day''s visit of this guest at this place: makes it, or joins the one already there, and answers its id.';

-- ── The owner's settings ───────────────────────────────────────────────────

create or replace function public.reward_settings_save(
  p_place_id uuid,
  p_visits_to_fill integer,
  p_enabled boolean,
  p_reward_line text,
  p_nearby_notice boolean,
  p_by uuid
)
returns jsonb
language plpgsql
security definer
set search_path = public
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
  insert into public.place_rewards as r (place_id, visits_to_fill, enabled, reward_line, nearby_notice, updated_by)
  values (p_place_id, p_visits_to_fill, p_enabled, v_line, p_nearby_notice, p_by)
  on conflict (place_id) do update
    set visits_to_fill = excluded.visits_to_fill,
        enabled = excluded.enabled,
        reward_line = excluded.reward_line,
        nearby_notice = excluded.nearby_notice,
        updated_at = now(),
        updated_by = excluded.updated_by
  returning r.* into v_row;
  return jsonb_build_object('outcome', 'saved', 'visits_to_fill', v_row.visits_to_fill, 'enabled', v_row.enabled,
    'reward_line', v_row.reward_line, 'nearby_notice', v_row.nearby_notice);
end;
$$;

comment on function public.reward_settings_save(uuid, integer, boolean, text, boolean, uuid) is
  'MESITA-7702: saves a place''s Rewards number (5, 8 or 10), its switch, the optional line that names the reward (blank is none) and the nearby notice. Touches no membership: a changed number applies to each card''s next cycle. Outcomes: saved, bad_number, bad_switch, line_too_long, no_place.';

-- ── Join and leave ─────────────────────────────────────────────────────────

create or replace function public.reward_join(p_place_id uuid, p_consumer_id uuid)
returns jsonb
language plpgsql
security definer
set search_path = public
as $$
declare
  v_set public.place_rewards;
  v_m public.reward_memberships;
  v_new boolean := false;
begin
  select * into v_set from public.place_rewards where place_id = p_place_id;
  if not found or not v_set.enabled then
    return jsonb_build_object('outcome', 'off');
  end if;
  if not exists (select 1 from public.consumers where id = p_consumer_id and deleted_at is null) then
    return jsonb_build_object('outcome', 'no_guest');
  end if;

  insert into public.reward_memberships (place_id, consumer_id, visits_to_fill)
  values (p_place_id, p_consumer_id, v_set.visits_to_fill)
  on conflict (place_id, consumer_id) do nothing
  returning * into v_m;
  if found then
    v_new := true;
  else
    select * into v_m from public.reward_memberships
      where place_id = p_place_id and consumer_id = p_consumer_id
      for update;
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
  'MESITA-7702: a guest takes a place''s Rewards card. The card''s target is the place''s number now. A guest who left comes back to the same card and count. Outcomes: joined, rejoined, already, off (the place has no card on), no_guest.';

create or replace function public.reward_leave(p_place_id uuid, p_consumer_id uuid)
returns jsonb
language plpgsql
security definer
set search_path = public
as $$
declare
  v_m public.reward_memberships;
begin
  select * into v_m from public.reward_memberships
    where place_id = p_place_id and consumer_id = p_consumer_id
    for update;
  if not found then
    return jsonb_build_object('outcome', 'not_member');
  end if;
  if v_m.left_at is not null then
    return jsonb_build_object('outcome', 'already');
  end if;
  update public.reward_memberships set left_at = now(), updated_at = now() where id = v_m.id;
  insert into public.reward_events (membership_id, place_id, consumer_id, kind, cycle, visits, local_day)
  values (v_m.id, v_m.place_id, v_m.consumer_id, 'left', v_m.cycle, v_m.visits, public.reward_local_day(v_m.place_id));
  return jsonb_build_object('outcome', 'left');
end;
$$;

comment on function public.reward_leave(uuid, uuid) is
  'MESITA-7702: a guest leaves a place''s Rewards card. The row and its count stay; no visit counts while left. Outcomes: left, already, not_member.';

-- ── The scan: a visit ──────────────────────────────────────────────────────

create or replace function public.reward_visit(p_membership_id uuid, p_place_id uuid)
returns jsonb
language plpgsql
security definer
set search_path = public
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
  if not exists (select 1 from public.place_rewards where place_id = v_m.place_id and enabled) then
    return jsonb_build_object('outcome', 'off');
  end if;
  if v_m.left_at is not null then
    return jsonb_build_object('outcome', 'left');
  end if;
  -- Rule 2: a full card counts nothing until it is redeemed.
  if v_m.full_at is not null then
    return jsonb_build_object('outcome', 'full', 'membership_id', v_m.id,
      'visits', v_m.visits, 'visits_to_fill', v_m.visits_to_fill, 'cycle', v_m.cycle);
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
  insert into public.reward_events (membership_id, visit_id, place_id, consumer_id, kind, cycle, visits, local_day)
  values (v_m.id, v_visit, v_m.place_id, v_m.consumer_id, 'visit', v_m.cycle, v_visits, v_day);
  if v_full then
    insert into public.reward_events (membership_id, visit_id, place_id, consumer_id, kind, cycle, visits, local_day)
    values (v_m.id, v_visit, v_m.place_id, v_m.consumer_id, 'full', v_m.cycle, v_visits, v_day);
  end if;

  return jsonb_build_object('outcome', case when v_full then 'filled' else 'counted' end, 'membership_id', v_m.id,
    'visit_id', v_visit, 'visits', v_visits, 'visits_to_fill', v_m.visits_to_fill, 'cycle', v_m.cycle);
end;
$$;

comment on function public.reward_visit(uuid, uuid) is
  'MESITA-7702: the scan. Counts one visit on a guest''s card at this place, at most one per calendar day of the place, and none on a full card. The visit that fills the card also writes the full event. Outcomes: counted, filled, already_today, full, left, off, not_member.';

-- ── Given: redeem a full card ──────────────────────────────────────────────

create or replace function public.reward_redeem(p_membership_id uuid, p_place_id uuid)
returns jsonb
language plpgsql
security definer
set search_path = public
as $$
declare
  v_m public.reward_memberships;
  v_next smallint;
  v_day date;
begin
  select * into v_m from public.reward_memberships
    where id = p_membership_id and place_id = p_place_id
    for update;
  if not found then
    return jsonb_build_object('outcome', 'not_member');
  end if;
  if v_m.full_at is null then
    return jsonb_build_object('outcome', 'not_full', 'membership_id', v_m.id,
      'visits', v_m.visits, 'visits_to_fill', v_m.visits_to_fill, 'cycle', v_m.cycle);
  end if;

  -- Given on the day the card filled joins that day's visit; on a later day
  -- it is that day's visit, with a reward part and no new count.
  v_day := public.reward_local_day(v_m.place_id);
  insert into public.reward_events (membership_id, visit_id, place_id, consumer_id, kind, cycle, visits, local_day)
  values (v_m.id, public.place_visit_touch(v_m.place_id, v_m.consumer_id, v_day), v_m.place_id, v_m.consumer_id,
          'redeemed', v_m.cycle, v_m.visits, v_day);

  -- Rule 3: the next cycle takes the place's number as it is now.
  select r.visits_to_fill into v_next from public.place_rewards r where r.place_id = v_m.place_id;
  update public.reward_memberships
    set visits = 0,
        visits_to_fill = coalesce(v_next, v_m.visits_to_fill),
        cycle = v_m.cycle + 1,
        full_at = null,
        updated_at = now()
    where id = v_m.id
    returning * into v_m;

  return jsonb_build_object('outcome', 'redeemed', 'membership_id', v_m.id,
    'visits', v_m.visits, 'visits_to_fill', v_m.visits_to_fill, 'cycle', v_m.cycle);
end;
$$;

comment on function public.reward_redeem(uuid, uuid) is
  'MESITA-7702: Given. Marks a full card redeemed and starts its next cycle at zero, with the place''s number as it is now. The day''s visit stays counted, so the new cycle''s first visit is another day. Works while the place''s card is off or the guest has left: what was earned is owed. Outcomes: redeemed, not_full, not_member.';

-- ── The owner's four numbers ───────────────────────────────────────────────

create or replace function public.reward_place_stats(p_place_id uuid)
returns jsonb
language sql
stable
security definer
set search_path = public
as $$
  select jsonb_build_object(
    'members', (select count(*) from public.reward_memberships m where m.place_id = p_place_id and m.left_at is null),
    'visits', (select count(*) from public.reward_events e where e.place_id = p_place_id and e.kind = 'visit'),
    'cards_filled', (select count(*) from public.reward_events e where e.place_id = p_place_id and e.kind = 'full'),
    'rewards_given', (select count(*) from public.reward_events e where e.place_id = p_place_id and e.kind = 'redeemed')
  );
$$;

comment on function public.reward_place_stats(uuid) is
  'MESITA-7702: a place''s four Rewards numbers, all time: members (guests holding the card now), visits, cards_filled, rewards_given.';

-- ── Grants: the service role only ──────────────────────────────────────────

revoke all on function public.reward_local_day(uuid) from public, anon, authenticated;
revoke all on function public.reward_settings_save(uuid, integer, boolean, text, boolean, uuid) from public, anon, authenticated;
revoke all on function public.reward_join(uuid, uuid) from public, anon, authenticated;
revoke all on function public.reward_leave(uuid, uuid) from public, anon, authenticated;
revoke all on function public.reward_visit(uuid, uuid) from public, anon, authenticated;
revoke all on function public.reward_redeem(uuid, uuid) from public, anon, authenticated;
revoke all on function public.reward_place_stats(uuid) from public, anon, authenticated;
revoke all on function public.place_visit_touch(uuid, uuid, date) from public, anon, authenticated;
grant execute on function public.reward_local_day(uuid) to service_role;
grant execute on function public.reward_settings_save(uuid, integer, boolean, text, boolean, uuid) to service_role;
grant execute on function public.reward_join(uuid, uuid) to service_role;
grant execute on function public.reward_leave(uuid, uuid) to service_role;
grant execute on function public.reward_visit(uuid, uuid) to service_role;
grant execute on function public.reward_redeem(uuid, uuid) to service_role;
grant execute on function public.reward_place_stats(uuid) to service_role;
grant execute on function public.place_visit_touch(uuid, uuid, date) to service_role;
