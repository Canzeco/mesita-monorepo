-- MESITA-8068: every visits card takes 7 stamps (Pato, 2026-12-26: "always 7
-- stamps"). A place no longer picks 5, 8 or 10. No place had a card yet; were
-- one made before this runs, a full card stays full and is still owed, and a
-- running one keeps its count, one short of full at most.

alter table public.place_rewards drop constraint place_rewards_visits_to_fill_check;
alter table public.reward_memberships drop constraint reward_memberships_visits_to_fill_check;

update public.place_rewards set visits_to_fill = 7 where visits_to_fill <> 7;
update public.reward_memberships
  set visits = case when full_at is not null then 7 else least(visits, 6) end, visits_to_fill = 7
  where visits_to_fill <> 7;

alter table public.place_rewards alter column visits_to_fill set default 7;
alter table public.place_rewards add constraint place_rewards_visits_to_fill_check check (visits_to_fill = 7);
alter table public.reward_memberships add constraint reward_memberships_visits_to_fill_check check (visits_to_fill = 7);

comment on table public.place_rewards is
  'MESITA-7702, MESITA-8068: a place''s Rewards card. visits_to_fill is 7 at every place; enabled is the place''s own switch. No row = the place never set a card up.';

-- p_visits_to_fill stays so the deployed function keeps calling it. It is not read.
create or replace function public.reward_settings_save(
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
  if p_enabled is null or p_nearby_notice is null then
    return jsonb_build_object('outcome', 'bad_switch');
  end if;
  if char_length(v_line) > 60 then
    return jsonb_build_object('outcome', 'line_too_long');
  end if;
  if not exists (select 1 from public.places where id = p_place_id) then
    return jsonb_build_object('outcome', 'no_place');
  end if;
  -- Only this row moves: a save touches no card.
  if p_expect_updated_at is not null then
    -- The stamp is compared by the update itself, so two saves cannot both pass.
    update public.place_rewards r
      set enabled = p_enabled,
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
    insert into public.place_rewards as r (place_id, enabled, reward_line, nearby_notice, updated_at, updated_by)
    values (p_place_id, p_enabled, v_line, p_nearby_notice, clock_timestamp(), p_by)
    on conflict (place_id) do update
      set enabled = excluded.enabled,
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
  'MESITA-7702, MESITA-7730, MESITA-8068: saves a place''s Rewards switch, the optional line that names the reward (blank is none) and the nearby notice. p_visits_to_fill is not read: every card takes 7. Given p_expect_updated_at, saves only while the row still carries it; without one the last save wins. Touches no membership. Outcomes: saved (with updated_at), stale, bad_switch, line_too_long, no_place.';
