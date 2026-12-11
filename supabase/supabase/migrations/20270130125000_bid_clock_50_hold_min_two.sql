-- MESITA-6646 — The bid clock: 50% falling 1 point a minute to 20%, then 30
-- minutes at 20%; a bid goes to at least two places (Pato, 2026-12-10).
--
-- Before: a bid started at 100%, fell 2 points a minute to 20% and expired
-- there (40 minutes), and could go to a single place (MESITA-6542). With
-- several places racing for the same bids, a 100% start hands the money to
-- the places most hungry for cash; at 50% the good ones still accept. A bid
-- sent to one place is no race at all.
--
--   1. bid_config gains hold_min (minutes a bid stays at its floor before it
--      expires, default 30) and min_places (default 2, never over
--      max_places). The one row becomes start 50%, floor 20%, 1 point a
--      minute, hold 30: the fall takes 30 minutes and the bid lives 60. The
--      column defaults follow, so a rebuilt database reads the same.
--   2. wallet_bid_open refuses fewer than min_places places with
--      too_few_places (+min_places), after the place checks, and sets
--      expires_at = now + (start - floor) / decay + hold_min minutes. Every
--      other line is the body of 20270129213700_bid_place_gates.sql; the
--      signature and grants are unchanged.
--
-- wallet_bid_bonus_bps already never goes under the floor, so the hold needs
-- no change there; Accept, the expiry cron and the team's pushes read each
-- bid's own numbers and expires_at. A bid live when this runs keeps the
-- numbers and the end it was sent with.
--
-- Safe on live data and idempotent: add column if not exists, one row set to
-- fixed values, create or replace.
-- Rollback: update bid_config set start_bps = 10000, decay_bps_per_min = 200,
-- hold_min = 0, min_places = 1; (the columns may stay); restore
-- wallet_bid_open from 20270129213700_bid_place_gates.sql.

alter table public.bid_config
  add column if not exists hold_min integer not null default 30 check (hold_min between 0 and 1440),
  add column if not exists min_places integer not null default 2;
alter table public.bid_config drop constraint if exists bid_config_min_places_check;
alter table public.bid_config add constraint bid_config_min_places_check check (min_places between 1 and max_places);
alter table public.bid_config
  alter column start_bps set default 5000,
  alter column decay_bps_per_min set default 100;

update public.bid_config
   set start_bps = 5000, floor_bps = 2000, decay_bps_per_min = 100, hold_min = 30, min_places = 2, updated_at = now()
 where id
   and (start_bps, floor_bps, decay_bps_per_min, hold_min, min_places) is distinct from (5000, 2000, 100, 30, 2);

comment on table public.bid_config is
  'MESITA-6542, MESITA-6646: the Bids numbers, one row. A bid starts at start_bps (50%) and its bonus falls decay_bps_per_min (1 point) a minute down to floor_bps (20%), then stays there hold_min (30) minutes; it lives (start_bps - floor_bps) / decay_bps_per_min + hold_min minutes (60). A guest sends one bid to min_places (2) to max_places (10) places. Each bid keeps the numbers it was sent with, so a change moves only bids sent after it. EF-only.';

create or replace function public.wallet_bid_open(
  p_consumer_id uuid, p_request_id uuid, p_amount_cents integer, p_place_ids uuid[],
  p_card_pm_id text, p_show_profile boolean, p_livemode boolean)
 returns jsonb
 language plpgsql
 security definer
 set search_path to pg_catalog, public, pg_temp
as $function$
declare
  v_cfg public.bid_config;
  v_places uuid[];
  v_bad uuid[];
  v_bid uuid;
  v_minutes numeric;
begin
  select id into v_bid from public.wallet_bids where consumer_id = p_consumer_id and request_id = p_request_id;
  if v_bid is not null then
    return jsonb_build_object('ok', true, 'bid_id', v_bid, 'replay', true);
  end if;
  if p_amount_cents is null or p_amount_cents not in (20000, 50000, 100000) then
    return jsonb_build_object('ok', false, 'code', 'bad_amount');
  end if;
  select * into v_cfg from public.bid_config where id;
  if not found then
    return jsonb_build_object('ok', false, 'code', 'not_configured');
  end if;
  select coalesce(array_agg(distinct x), '{}') into v_places from unnest(coalesce(p_place_ids, '{}')) x where x is not null;
  if cardinality(v_places) = 0 then
    return jsonb_build_object('ok', false, 'code', 'no_places');
  end if;
  if cardinality(v_places) > v_cfg.max_places then
    return jsonb_build_object('ok', false, 'code', 'too_many_places', 'max_places', v_cfg.max_places);
  end if;
  select coalesce(array_agg(x), '{}') into v_bad
    from unnest(v_places) x
   where not exists (
     select 1 from public.places p
       left join public.place_settings s on s.place_id = p.id
      where p.id = x and p.status = 'active' and lower(p.currency) = 'mxn'
        and coalesce(s.bids, false)
        -- MESITA-6588: a closed place, one Mesita stopped selling vouchers
        -- at, or one whose owner switched card payments off takes no bid.
        and p.closed_at is null
        and not coalesce(s.admin_vouchers_off, false)
        and coalesce(s.stripe_payments, true));
  if cardinality(v_bad) > 0 then
    return jsonb_build_object('ok', false, 'code', 'place_unavailable', 'place_ids', to_jsonb(v_bad));
  end if;
  -- MESITA-6646: a bid is a race, so it goes to at least min_places places.
  -- After the place checks: one place that cannot take a bid is still
  -- refused by name.
  if cardinality(v_places) < v_cfg.min_places then
    return jsonb_build_object('ok', false, 'code', 'too_few_places', 'min_places', v_cfg.min_places);
  end if;
  -- MESITA-6646: the fall, then hold_min minutes at the floor.
  v_minutes := (v_cfg.start_bps - v_cfg.floor_bps)::numeric / v_cfg.decay_bps_per_min + v_cfg.hold_min;
  -- The guest's own bid past its time ends now, not at the next minute of
  -- the cron: it must not hold the one-live-bid rule against a new bid.
  update public.wallet_bids set status = 'expired', ended_at = now(), updated_at = now()
   where consumer_id = p_consumer_id and status = 'live' and expires_at <= now();
  begin
    insert into public.wallet_bids (consumer_id, request_id, livemode, currency, amount_cents, start_bps, floor_bps,
                                    decay_bps_per_min, expires_at, show_profile, card_pm_id)
    values (p_consumer_id, p_request_id, p_livemode, 'mxn', p_amount_cents, v_cfg.start_bps, v_cfg.floor_bps,
            v_cfg.decay_bps_per_min, now() + make_interval(secs => v_minutes * 60), coalesce(p_show_profile, false),
            p_card_pm_id)
    returning id into v_bid;
  exception when unique_violation then
    select id into v_bid from public.wallet_bids where consumer_id = p_consumer_id and request_id = p_request_id;
    if v_bid is not null then
      return jsonb_build_object('ok', true, 'bid_id', v_bid, 'replay', true);
    end if;
    select id into v_bid from public.wallet_bids
     where consumer_id = p_consumer_id and status in ('live', 'accepting') limit 1;
    return jsonb_build_object('ok', false, 'code', 'live_bid', 'bid_id', v_bid);
  end;
  insert into public.wallet_bid_places (bid_id, place_id) select v_bid, x from unnest(v_places) x;
  return jsonb_build_object('ok', true, 'bid_id', v_bid);
end;
$function$;
revoke all on function public.wallet_bid_open(uuid, uuid, integer, uuid[], text, boolean, boolean) from public, anon, authenticated;
grant execute on function public.wallet_bid_open(uuid, uuid, integer, uuid[], text, boolean, boolean) to service_role;
comment on function public.wallet_bid_open(uuid, uuid, integer, uuid[], text, boolean, boolean) is
  'MESITA-6542, MESITA-6646: a guest sends one bid of MX$200, MX$500 or MX$1,000 (amount in centavos) to bid_config.min_places..max_places places, each active, in MXN, with place_settings.bids on, not closed (places.closed_at null), admin_vouchers_off off and stripe_payments on (MESITA-6588). Copies bid_config onto the bid and sets expires_at = now + (start - floor) / decay + hold_min minutes. Idempotent on (consumer, request_id): answers { ok, bid_id, replay: true }. Answers { ok, bid_id } or { ok: false, code: bad_amount | not_configured | no_places | too_many_places (+max_places) | place_unavailable (+place_ids) | too_few_places (+min_places) | live_bid (+bid_id: the guest already has a live or accepting bid) }. Called by consumer-bid-send. Service role only.';
