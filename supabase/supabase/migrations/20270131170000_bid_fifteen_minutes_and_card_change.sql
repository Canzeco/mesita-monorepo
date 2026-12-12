-- MESITA-6762 — A bid's bonus drops 2 points a minute and the bid ends at
-- 15 minutes; the guest can change the card on a live bid (Pato, 2026-12-11).
--
-- Before: 1 point a minute from 50% to 20%, then 30 minutes at 20% (60
-- minutes in all, MESITA-6646), and a bid kept the card it was sent with.
--
--   1. bid_config: decay_bps_per_min 100 → 200, hold_min 30 → 0. The fall
--      takes 15 minutes and there is no flat part, so wallet_bid_open's
--      expires_at = now + (start - floor) / decay + hold_min is 15 minutes.
--      The column defaults follow. The start, the floor and the least places
--      stay.
--   2. wallet_bid_team_stage_due: the team's third push goes out in the last
--      5 minutes, not the last 10, which would be most of a 15-minute bid.
--      Twin: LAST_MINUTES in _shared/wallet/bid-team-push.ts.
--   3. wallet_bid_set_card: swaps the card of a live bid, under the bid's row
--      lock. Accept takes the same lock and reads the card there, so a place
--      charges the old card or the new one, never half of each.
--
-- A bid live when this runs keeps the numbers and the end it was sent with.
--
-- Safe on live data and idempotent: defaults, one row set to fixed values,
-- create or replace.
-- Rollback: update bid_config set decay_bps_per_min = 100, hold_min = 30;
-- restore wallet_bid_team_stage_due from 20270129204500_bid_team_pushes.sql;
-- drop function wallet_bid_set_card(uuid, uuid, text).

alter table public.bid_config
  alter column decay_bps_per_min set default 200,
  alter column hold_min set default 0;

update public.bid_config
   set decay_bps_per_min = 200, hold_min = 0, updated_at = now()
 where id
   and (decay_bps_per_min, hold_min) is distinct from (200, 0);

comment on table public.bid_config is
  'MESITA-6542, MESITA-6646, MESITA-6762: the Bids numbers, one row. A bid starts at start_bps (50%) and its bonus falls decay_bps_per_min (2 points) a minute down to floor_bps (20%), then stays there hold_min (0) minutes; it lives (start_bps - floor_bps) / decay_bps_per_min + hold_min minutes (15). A guest sends one bid to min_places (2) to max_places (10) places. Each bid keeps the numbers it was sent with, so a change moves only bids sent after it. EF-only.';

create or replace function public.wallet_bid_team_stage_due(
  p_created_at timestamptz, p_start_bps integer, p_floor_bps integer, p_decay_bps_per_min integer,
  p_expires_at timestamptz, p_at timestamptz)
 returns smallint
 language sql
 immutable
 set search_path to pg_catalog, public, pg_temp
as $function$
  select case
    when p_expires_at - p_at <= interval '5 minutes' then 3
    when public.wallet_bid_bonus_bps(p_created_at, p_start_bps, p_floor_bps, p_decay_bps_per_min, p_at)
         <= p_start_bps - (p_start_bps - p_floor_bps) / 2 then 2
    else 1
  end::smallint;
$function$;
revoke all on function public.wallet_bid_team_stage_due(timestamptz, integer, integer, integer, timestamptz, timestamptz) from public, anon, authenticated;
grant execute on function public.wallet_bid_team_stage_due(timestamptz, integer, integer, integer, timestamptz, timestamptz) to service_role;
comment on function public.wallet_bid_team_stage_due(timestamptz, integer, integer, integer, timestamptz, timestamptz) is
  'MESITA-6545, MESITA-6762: the highest team-push stage due for a bid at p_at: 3 when 5 minutes or less are left, else 2 when the bonus (wallet_bid_bonus_bps) is at or under start - (start - floor) / 2 (integer division: 35% with the defaults, minute 7.5), else 1. Twin of bidTeamStageDue in _shared/wallet/bid-team-push.ts. Service role only.';
comment on table public.wallet_bid_team_pushes is
  'MESITA-6545: the team pushes of a bid, one row per (bid, place, stage): 1 at the start, 2 halfway down the fall (35% with the defaults), 3 in the last 5 minutes. attempts counts tries (at most 3); claimed_at holds a try for 2 minutes; outcome is terminal: sent, no_device (nobody of the team could be told, not retried) or skipped_lower_stage (a higher stage was already due). Holds no token, amount or person. Written only by wallet_bid_team_push_claim, wallet_bid_team_push_done and wallet_bid_team_pushes_due. EF-only.';

-- The guest puts another card on their live bid. The door proves the card is
-- theirs and has its bank approve it before it calls this; a bid a place is
-- charging keeps the card it is being charged on.
create or replace function public.wallet_bid_set_card(p_consumer_id uuid, p_bid_id uuid, p_card_pm_id text)
 returns jsonb
 language plpgsql
 security definer
 set search_path to pg_catalog, public, pg_temp
as $function$
declare
  v public.wallet_bids;
begin
  if coalesce(p_card_pm_id, '') = '' then
    return jsonb_build_object('ok', false, 'code', 'bad_card');
  end if;
  select * into v from public.wallet_bids where id = p_bid_id and consumer_id = p_consumer_id for update;
  if not found then
    return jsonb_build_object('ok', false, 'code', 'not_found');
  end if;
  if v.status <> 'live' then
    return jsonb_build_object('ok', false, 'code', 'not_live', 'status', v.status);
  end if;
  if v.expires_at <= now() then
    update public.wallet_bids set status = 'expired', ended_at = now(), updated_at = now() where id = v.id;
    return jsonb_build_object('ok', false, 'code', 'not_live', 'status', 'expired');
  end if;
  if v.card_pm_id is distinct from p_card_pm_id then
    update public.wallet_bids set card_pm_id = p_card_pm_id, updated_at = now() where id = v.id;
  end if;
  return jsonb_build_object('ok', true, 'status', 'live');
end;
$function$;
revoke all on function public.wallet_bid_set_card(uuid, uuid, text) from public, anon, authenticated;
grant execute on function public.wallet_bid_set_card(uuid, uuid, text) to service_role;
comment on function public.wallet_bid_set_card(uuid, uuid, text) is
  'MESITA-6762: the guest changes the saved card their own live bid will charge, under the bid''s row lock. Nothing else on the bid moves. Answers { ok, status: live } (the same card again too) or { ok: false, code: bad_card | not_found | not_live (+status: accepting, accepted, expired, cancelled, failed) }. A bid past its time reads expired. The caller proves the card is the guest''s and checks it with its bank first. Called by consumer-bid-card. Service role only.';
