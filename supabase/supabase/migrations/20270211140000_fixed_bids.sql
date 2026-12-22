-- MESITA-7662: the fixed bid (Pato, 2026-12-22). A bid is a Small Bid or a
-- Big Bid at a fixed bonus that never falls: MX$200 at +50%, MX$2,000 at
-- +60% (US$10 and US$100 in dollars: the Small and Big voucher prices). It
-- goes to at least two places, lives 10 minutes, and each place answers
-- Not now or Accept; the first Accept whose charge succeeds wins. A card the
-- bank refuses at Accept ends only that place's Accept: the bid stays open
-- for the others. The bonus waits 3 hours (BID_BONUS_WAIT_SEC, money.ts).
-- Mesita's fee stays 5% of the price.
--
-- ADDITIVE. No bid, ticket or ledger row is rewritten or deleted: columns
-- are added, three CHECKs are widened, functions are replaced. Production
-- held 0 rows in wallet_bids and 0 wallet_purchases with voucher 'bid' when
-- this was written (read 2026-12-22), so no bid of the falling model is
-- open or owed. Each bid carries its own bonus numbers and end
-- (start_bps, floor_bps, decay_bps_per_min, expires_at), so a row of the
-- falling model would still read by its own.
--
-- A fixed bid is written start_bps = floor_bps = its bonus and
-- decay_bps_per_min = 0, so wallet_bid_bonus_bps answers the same number
-- at every moment and nothing that reads a bid needs a second rule.

-- ── The numbers ─────────────────────────────────────────────────────────────

alter table public.bid_config
  add column if not exists small_bonus_bps integer not null default 5000,
  add column if not exists big_bonus_bps integer not null default 6000,
  add column if not exists life_min integer not null default 10;
alter table public.bid_config
  add constraint bid_config_small_bonus_bps_check check (small_bonus_bps between 0 and 10000),
  add constraint bid_config_big_bonus_bps_check check (big_bonus_bps between 0 and 10000),
  add constraint bid_config_life_min_check check (life_min between 1 and 1440);
comment on column public.bid_config.small_bonus_bps is
  'MESITA-7662: the fixed bonus of a Small Bid, in basis points (5000 = +50%). Copied onto each bid when it is sent.';
comment on column public.bid_config.big_bonus_bps is
  'MESITA-7662: the fixed bonus of a Big Bid, in basis points (6000 = +60%). Copied onto each bid when it is sent.';
comment on column public.bid_config.life_min is
  'MESITA-7662: how many minutes the places have to answer a bid (10). Written into expires_at when it is sent.';
comment on column public.bid_config.start_bps is
  'The falling bonus''s start, used by bids sent before MESITA-7662. No new bid reads it.';
comment on column public.bid_config.floor_bps is
  'The falling bonus''s floor, used by bids sent before MESITA-7662. No new bid reads it.';
comment on column public.bid_config.decay_bps_per_min is
  'The falling bonus''s fall per minute, used by bids sent before MESITA-7662. No new bid reads it.';
comment on column public.bid_config.hold_min is
  'Minutes at the floor, used by bids sent before MESITA-7662. No new bid reads it.';

-- A fixed bid has no fall: floor = start and decay 0.
alter table public.wallet_bids drop constraint wallet_bids_decay_bps_per_min_check;
alter table public.wallet_bids
  add constraint wallet_bids_decay_bps_per_min_check check (decay_bps_per_min between 0 and 10000);
alter table public.wallet_bids drop constraint wallet_bids_floor_check;
alter table public.wallet_bids
  add constraint wallet_bids_floor_check check (floor_bps >= 0 and floor_bps <= start_bps);
-- Every amount a bid may hold: today's two sizes and the ones sold before
-- (bid-amounts.ts BID_AMOUNTS_EVER is the twin).
alter table public.wallet_bids drop constraint wallet_bids_amount_by_currency_check;
alter table public.wallet_bids
  add constraint wallet_bids_amount_by_currency_check check (
    (currency = 'mxn' and amount_cents = any (array[20000, 50000, 100000, 200000]))
    or (currency = 'usd' and amount_cents = any (array[1000, 2000, 5000, 10000, 20000, 50000])));

create or replace function public.wallet_bid_amounts(p_currency text)
 returns integer[]
 language sql
 immutable
 set search_path to pg_catalog, public, pg_temp
as $function$
  select case lower(coalesce(p_currency, ''))
    when 'mxn' then array[20000, 200000]
    when 'usd' then array[1000, 10000]
    else '{}'::integer[]
  end;
$function$;
comment on function public.wallet_bid_amounts(text) is
  'MESITA-7662: the two amounts a guest may bid in a currency, the Small Bid first and the Big Bid second (the Small and Big voucher prices); empty where bids are off. The SQL twin of BID_AMOUNTS_BY_CURRENCY (bid-amounts.ts), pinned equal by bids.test.ts.';

-- ── Each place's answer ─────────────────────────────────────────────────────

alter table public.wallet_bid_places
  add column if not exists answer text,
  add column if not exists answered_at timestamptz,
  add column if not exists answered_by uuid;
alter table public.wallet_bid_places
  add constraint wallet_bid_places_answer_check check (answer is null or answer in ('not_now', 'card_declined', 'accepted')),
  add constraint wallet_bid_places_answered_shape check ((answer is null) = (answered_at is null));
comment on column public.wallet_bid_places.answer is
  'MESITA-7662: what this place did with the bid. null: nothing yet. not_now: it passed (final for this bid). card_declined: it accepted and the guest''s bank refused the card, so its Accept did not count (final for this place). accepted: it won.';
comment on column public.wallet_bid_places.answered_at is 'MESITA-7662: when the place answered.';
comment on column public.wallet_bid_places.answered_by is
  'MESITA-7662: the team member (auth user id) who pressed Not now, when known. No foreign key: a record of who, kept after the seat is gone.';
grant update on public.wallet_bid_places to service_role;

-- ── A place's bids left ─────────────────────────────────────────────────────

create or replace function public.wallet_bid_place_room(p_place_id uuid, p_livemode boolean)
 returns bigint
 language plpgsql
 stable
 security definer
 set search_path to pg_catalog, public, pg_temp
as $function$
declare
  v_info jsonb := public.place_credit_limit_info(p_place_id, p_livemode);
  v_currency text := v_info ->> 'currency';
  v_limit bigint := coalesce((v_info ->> 'limit_cents')::bigint, 0);
  v_account uuid := internal.commerce_account_open_id(p_place_id);
begin
  if v_currency is null or v_currency !~ '^[a-z]{3}$' or v_limit <= 0 then
    return 0;
  end if;
  -- The same two stops wallet_open_purchase reads (MESITA-7108): a place
  -- that is closing, or whose new owner has not signed the Commerce account,
  -- sells no credit, so it has no bid left.
  if internal.place_closing(p_place_id) or exists (
       select 1 from public.loyalty_cards_contracts c
        where c.commerce_account_id = v_account and c.ended_at is null
          and (not c.owner_current or internal.commerce_guarantor_missing(c.id))) then
    return 0;
  end if;
  return greatest(0, v_limit - public.wallet_place_outstanding(p_place_id, v_currency, p_livemode));
end;
$function$;
revoke all on function public.wallet_bid_place_room(uuid, boolean) from public, anon, authenticated;
grant execute on function public.wallet_bid_place_room(uuid, boolean) to service_role;
comment on function public.wallet_bid_place_room(uuid, boolean) is
  'MESITA-7662: the room a place has for more credit now, in hundredths of its own currency: its balance limit (place_credit_limit_info) less its outstanding credit (wallet_place_outstanding), never under 0; 0 for a place with no limit. A place''s bids left for a size is this divided by that size''s full credit (price plus bonus), rounded down: bids have no cap of their own, so they share the room vouchers use. Service role only.';

create or replace function public.wallet_bid_places_room(p_place_ids uuid[], p_livemode boolean)
 returns table (place_id uuid, room_cents bigint)
 language sql
 stable
 security definer
 set search_path to pg_catalog, public, pg_temp
as $function$
  select x, public.wallet_bid_place_room(x, p_livemode)
    from (select distinct unnest(coalesce(p_place_ids, '{}')) as x) ids
   where x is not null;
$function$;
revoke all on function public.wallet_bid_places_room(uuid[], boolean) from public, anon, authenticated;
grant execute on function public.wallet_bid_places_room(uuid[], boolean) to service_role;
comment on function public.wallet_bid_places_room(uuid[], boolean) is
  'MESITA-7662: wallet_bid_place_room for many places at once, for the lists that show each place''s bids left. Service role only.';

-- ── Send ────────────────────────────────────────────────────────────────────

create or replace function public.wallet_bid_open(p_consumer_id uuid, p_request_id uuid, p_amount_cents integer, p_place_ids uuid[], p_card_pm_id text, p_show_profile boolean, p_livemode boolean, p_currency text)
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
  v_currency text := lower(coalesce(p_currency, 'mxn'));
  v_currencies text[];
  v_amounts integer[];
  v_bps integer;
  v_credit bigint;
begin
  select id into v_bid from public.wallet_bids where consumer_id = p_consumer_id and request_id = p_request_id;
  if v_bid is not null then
    return jsonb_build_object('ok', true, 'bid_id', v_bid, 'replay', true);
  end if;
  -- MESITA-7662: the amount is one of its currency's two sizes; a currency
  -- bids are off in has none.
  v_amounts := public.wallet_bid_amounts(v_currency);
  if p_amount_cents is null or not (p_amount_cents = any (v_amounts)) then
    return jsonb_build_object('ok', false, 'code', 'bad_amount');
  end if;
  select * into v_cfg from public.bid_config where id;
  if not found then
    return jsonb_build_object('ok', false, 'code', 'not_configured');
  end if;
  -- The size's fixed bonus: the first amount is the Small Bid, the second
  -- the Big Bid. Whole units of the currency, rounded down, as Accept writes it.
  v_bps := case when p_amount_cents = v_amounts[1] then v_cfg.small_bonus_bps else v_cfg.big_bonus_bps end;
  v_credit := p_amount_cents + (floor(p_amount_cents::numeric * v_bps / 10000 / 100) * 100)::bigint;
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
      where p.id = x and p.status = 'active' and lower(p.currency) in ('mxn', 'usd')
        and coalesce(s.bids, false)
        -- MESITA-6588: a closed place, one Mesita stopped selling vouchers
        -- at, or one whose owner switched card payments off takes no bid.
        and p.closed_at is null
        and not coalesce(s.admin_vouchers_off, false)
        and coalesce(s.stripe_payments, true));
  if cardinality(v_bad) > 0 then
    return jsonb_build_object('ok', false, 'code', 'place_unavailable', 'place_ids', to_jsonb(v_bad));
  end if;
  -- MESITA-6773: one currency per bid. Every place shares one, and it is
  -- the one the guest picked the amount in.
  select coalesce(array_agg(distinct lower(p.currency)), '{}') into v_currencies
    from public.places p where p.id = any (v_places);
  if cardinality(v_currencies) > 1 then
    return jsonb_build_object('ok', false, 'code', 'mixed_currency', 'place_ids', to_jsonb(v_places));
  end if;
  if v_currencies[1] is distinct from v_currency then
    return jsonb_build_object('ok', false, 'code', 'currency_mismatch', 'currency', v_currencies[1]);
  end if;
  -- MESITA-7662: a place with no bid of this size left (its room does not
  -- hold the full credit) cannot be picked. Accept checks the room again.
  select coalesce(array_agg(x), '{}') into v_bad
    from unnest(v_places) x
   where public.wallet_bid_place_room(x, p_livemode) < v_credit;
  if cardinality(v_bad) > 0 then
    return jsonb_build_object('ok', false, 'code', 'place_unavailable', 'reason', 'no_bids_left', 'place_ids', to_jsonb(v_bad));
  end if;
  -- MESITA-6646: a bid is a race, so it goes to at least min_places places.
  -- After the place checks: one place that cannot take a bid is still
  -- refused by name.
  if cardinality(v_places) < v_cfg.min_places then
    return jsonb_build_object('ok', false, 'code', 'too_few_places', 'min_places', v_cfg.min_places);
  end if;
  -- The guest's own bid past its time ends now, not at the next minute of
  -- the cron: it must not hold the one-live-bid rule against a new bid.
  update public.wallet_bids set status = 'expired', ended_at = now(), updated_at = now()
   where consumer_id = p_consumer_id and status = 'live' and expires_at <= now();
  begin
    insert into public.wallet_bids (consumer_id, request_id, livemode, currency, amount_cents, start_bps, floor_bps,
                                    decay_bps_per_min, expires_at, show_profile, card_pm_id)
    values (p_consumer_id, p_request_id, p_livemode, v_currency, p_amount_cents, v_bps, v_bps,
            0, now() + make_interval(mins => v_cfg.life_min), coalesce(p_show_profile, false),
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
comment on function public.wallet_bid_open(uuid, uuid, integer, uuid[], text, boolean, boolean, text) is
  'MESITA-7662: a guest sends one fixed bid. The amount is one of the currency''s two sizes (wallet_bid_amounts); its bonus is bid_config.small_bonus_bps or big_bonus_bps, written on the bid as start_bps = floor_bps with decay_bps_per_min 0, and it ends bid_config.life_min minutes later. From min_places to max_places places, each active, in pesos or dollars and all in the bid''s one currency, Bids on, not closed, vouchers not off, card payments on, and with room for the full credit (wallet_bid_place_room; else place_unavailable with reason no_bids_left). One live bid per guest. Charges nothing. Answers { ok, bid_id } (replay: true for the same request) or { ok: false, code: bad_amount | not_configured | no_places | too_many_places | place_unavailable | mixed_currency | currency_mismatch | too_few_places | live_bid }. Called by consumer-bid-send. Service role only.';

-- ── The team's push: one, at the start ──────────────────────────────────────

create or replace function public.wallet_bid_team_stage_due(p_created_at timestamp with time zone, p_start_bps integer, p_floor_bps integer, p_decay_bps_per_min integer, p_expires_at timestamp with time zone, p_at timestamp with time zone)
 returns smallint
 language sql
 immutable
 set search_path to pg_catalog, public, pg_temp
as $function$
  select case
    -- MESITA-7662: a fixed bid (no fall) is told once, "New bid".
    when p_decay_bps_per_min = 0 then 1
    when p_expires_at - p_at <= interval '5 minutes' then 3
    when public.wallet_bid_bonus_bps(p_created_at, p_start_bps, p_floor_bps, p_decay_bps_per_min, p_at)
         <= p_start_bps - (p_start_bps - p_floor_bps) / 2 then 2
    else 1
  end::smallint;
$function$;
comment on function public.wallet_bid_team_stage_due(timestamptz, integer, integer, integer, timestamptz, timestamptz) is
  'The team push stage due for a bid at p_at. A fixed bid (decay_bps_per_min 0, MESITA-7662) has one stage, 1, for its whole life: "New bid · 10 minutes to accept". A bid of the falling model keeps its three (start, halfway down, last 5 minutes). The SQL twin of bidTeamStageDue (bid-team-push.ts).';

-- ── When the guest's card is refused at a place's Accept ────────────────────

create or replace function internal.wallet_bid_card_declined(p_bid_id uuid, p_code text)
 returns text
 language plpgsql
 security definer
 set search_path to pg_catalog, public, pg_temp
as $function$
declare
  v public.wallet_bids;
  v_now timestamptz := now();
  v_open boolean;
begin
  -- The caller holds the bid's row lock and has checked it is accepting.
  select * into v from public.wallet_bids where id = p_bid_id;
  update public.wallet_bid_places
     set answer = 'card_declined', answered_at = v_now
   where bid_id = v.id and place_id = v.accepted_place_id and answer is null;
  v_open := v.expires_at > v_now
    and exists (select 1 from public.wallet_bid_places where bid_id = v.id and answer is null);
  if v_open then
    -- That Accept does not count: the bid is open again for the places
    -- that have not answered.
    update public.wallet_bids
       set status = 'live', accepted_place_id = null, accepted_at = null, accepted_bonus_bps = null,
           bonus_cents = null, purchase_id = null, failure_code = null, ended_at = null, updated_at = v_now
     where id = v.id;
    return 'live';
  end if;
  update public.wallet_bids
     set status = 'failed', ended_at = v_now, updated_at = v_now,
         failure_code = left(coalesce(p_code, 'charge_failed'), 64)
   where id = v.id;
  return 'failed';
end;
$function$;
revoke all on function internal.wallet_bid_card_declined(uuid, text) from public, anon, authenticated;
comment on function internal.wallet_bid_card_declined(uuid, text) is
  'MESITA-7662: the guest''s bank refused the card at a place''s Accept. That place is marked card_declined and is out of the bid. While time and another unanswered place remain the bid goes back to live with no place, bonus or purchase (nothing was charged); otherwise it is failed. Answers the new status. The caller holds the bid''s row lock. Called by wallet_bid_accept_close and wallet_bids_expire.';

create or replace function public.wallet_bid_accept_close(p_bid_id uuid, p_outcome text, p_code text default null::text, p_purchase_id uuid default null::uuid)
 returns jsonb
 language plpgsql
 security definer
 set search_path to pg_catalog, public, pg_temp
as $function$
declare
  v public.wallet_bids;
  v_status text;
begin
  if p_outcome not in ('accepted', 'failed') then
    return jsonb_build_object('ok', false, 'code', 'bad_outcome');
  end if;
  select * into v from public.wallet_bids where id = p_bid_id for update;
  if not found then
    return jsonb_build_object('ok', false, 'code', 'not_found');
  end if;
  -- MESITA-6591: a press whose purchase the bid no longer names (released
  -- place-side, then live again or accepted on another purchase) moves
  -- nothing.
  if p_purchase_id is not null and v.purchase_id is distinct from p_purchase_id then
    return jsonb_build_object('ok', false, 'code', 'not_accepting', 'status', v.status);
  end if;
  if v.status = p_outcome then
    return jsonb_build_object('ok', true, 'status', v.status, 'replay', true);
  end if;
  if v.status <> 'accepting' then
    return jsonb_build_object('ok', false, 'code', 'not_accepting', 'status', v.status);
  end if;
  if p_outcome = 'accepted' then
    update public.wallet_bids
       set status = 'accepted', ended_at = now(), updated_at = now(), failure_code = null
     where id = v.id;
    update public.wallet_bid_places
       set answer = 'accepted', answered_at = now()
     where bid_id = v.id and place_id = v.accepted_place_id and answer is null;
    return jsonb_build_object('ok', true, 'status', 'accepted');
  end if;
  -- MESITA-7662: a refused card ends this place's Accept, not the bid.
  v_status := internal.wallet_bid_card_declined(v.id, p_code);
  return jsonb_build_object('ok', true, 'status', v_status);
end;
$function$;
comment on function public.wallet_bid_accept_close(uuid, text, text, uuid) is
  'The last step of a place''s Accept, under the bid''s row lock, only while the bid is accepting and still names p_purchase_id (MESITA-6591). accepted: the charge succeeded; the bid is accepted and the place''s answer reads accepted. failed: the guest''s bank refused the card (MESITA-7662): that place is marked card_declined and the bid goes back to live for the places that have not answered, or is failed when none is left or its time is up (internal.wallet_bid_card_declined). Answers { ok, status: accepted | live | failed } (replay: true when already there) or { ok: false, code: bad_outcome | not_found | not_accepting }. Called by business-bid-accept. Service role only.';

-- ── Accept: a place that already answered is out ────────────────────────────

create or replace function public.wallet_bid_accept_open(p_bid_id uuid, p_place_id uuid, p_stripe_account_id text)
 returns jsonb
 language plpgsql
 security definer
 set search_path to pg_catalog, public, pg_temp
as $function$
declare
  v public.wallet_bids;
  v_now timestamptz := now();
  v_bps integer;
  v_bonus integer;
  v_fee integer;
  v_open jsonb;
  v_purchase uuid;
  v_request uuid;
  v_answer text;
  v_sent boolean;
begin
  if p_stripe_account_id is null or p_stripe_account_id !~ '^acct_' then
    return jsonb_build_object('ok', false, 'code', 'no_account');
  end if;
  select * into v from public.wallet_bids where id = p_bid_id for update;
  if found then
    select true, bp.answer into v_sent, v_answer
      from public.wallet_bid_places bp where bp.bid_id = p_bid_id and bp.place_id = p_place_id;
  end if;
  if not coalesce(v_sent, false) then
    return jsonb_build_object('ok', false, 'code', 'not_found');
  end if;
  if v.status in ('accepting', 'accepted') then
    if v.accepted_place_id = p_place_id then
      return jsonb_build_object('ok', true, 'replay', true, 'status', v.status, 'purchase_id', v.purchase_id,
                                'bonus_bps', v.accepted_bonus_bps, 'bonus_cents', v.bonus_cents,
                                'amount_cents', v.amount_cents, 'currency', v.currency, 'consumer_id', v.consumer_id,
                                'card_pm_id', v.card_pm_id, 'livemode', v.livemode);
    end if;
    return jsonb_build_object('ok', false, 'code', 'taken');
  end if;
  if v.status = 'live' and v.expires_at <= v_now then
    update public.wallet_bids set status = 'expired', ended_at = v_now, updated_at = v_now where id = v.id;
    return jsonb_build_object('ok', false, 'code', 'expired');
  end if;
  if v.status <> 'live' then
    return jsonb_build_object('ok', false, 'code', v.status);
  end if;
  -- MESITA-7662: Not now is final for this bid, and so is a card the bank
  -- refused at this place: the same card is not charged here twice.
  if v_answer = 'not_now' then
    return jsonb_build_object('ok', false, 'code', 'passed');
  end if;
  if v_answer = 'card_declined' then
    return jsonb_build_object('ok', false, 'code', 'card_declined');
  end if;
  if v.consumer_id is null then
    return jsonb_build_object('ok', false, 'code', 'cancelled');
  end if;
  -- MESITA-6773: bids are on in pesos and dollars only, and the place takes
  -- the bid's own currency.
  if v.currency not in ('mxn', 'usd')
     or not exists (select 1 from public.places where id = p_place_id and status = 'active' and lower(currency) = v.currency) then
    return jsonb_build_object('ok', false, 'code', 'currency_mismatch');
  end if;
  -- MESITA-6588: the place's closure and voucher switches, read under the
  -- bid's lock before any purchase opens: a closed place, one whose vouchers
  -- Mesita stopped, or one whose owner switched card payments off cannot
  -- accept (no guest card is charged for credit there). The place's purchase
  -- lock first, the one admin_close_place takes before it writes closed_at
  -- (wallet_open_purchase takes it again below; it is re-entrant): a close in
  -- flight commits before this read, so the read sees it.
  perform pg_advisory_xact_lock(hashtextextended('wallet_purchase_cap:' || p_place_id::text, 0));
  if not exists (
    select 1 from public.places p
      left join public.place_settings s on s.place_id = p.id
     where p.id = p_place_id and p.closed_at is null
       and not coalesce(s.admin_vouchers_off, false)
       and coalesce(s.stripe_payments, true)) then
    return jsonb_build_object('ok', false, 'code', 'place_off');
  end if;

  -- The bid's own bonus: fixed for a bid of MESITA-7662 (decay 0), the
  -- falling number now for one sent before it.
  v_bps := public.wallet_bid_bonus_bps(v.created_at, v.start_bps, v.floor_bps, v.decay_bps_per_min, v_now);
  -- The bonus in whole units of the bid's currency, rounded down: whole
  -- pesos or whole dollars, both counted in hundredths.
  -- bid-amounts.ts bidBonusCents is the twin.
  v_bonus := (floor(v.amount_cents::numeric * v_bps / 10000 / 100) * 100)::integer;
  -- Mesita's 5% of the price, the one rate for every sale (MESITA-7647;
  -- money.ts MESITA_FEE_BPS_BID is the twin). Stored on the row and taken by
  -- the bid's charge when money_config.collect_fee is on (MESITA-6768).
  v_fee := floor(v.amount_cents::numeric * 500 / 10000)::integer;

  -- MESITA-6591: the first Accept's purchase carries the bid's id as its
  -- request_id, as before. A bid back to live after a refused Accept already
  -- has that row, failed: the next Accept, by another place, opens a fresh
  -- row under a new request_id (wallet_purchases_request_idx would answer
  -- `duplicate`).
  v_request := case
    when exists (select 1 from public.wallet_purchases where consumer_id = v.consumer_id and request_id = v.id)
      then gen_random_uuid()
    else v.id
  end;

  v_open := public.wallet_open_purchase(
    jsonb_build_object('consumer_id', v.consumer_id, 'place_id', p_place_id, 'amount_cents', v.amount_cents,
                       'currency', v.currency, 'livemode', v.livemode, 'stripe_account_id', p_stripe_account_id,
                       'voucher', 'bid', 'bonus_cents', v_bonus, 'application_fee_cents', v_fee,
                       'request_id', v_request, 'pay_source', 'card', 'pay_window_minutes', 10),
    '[]'::jsonb, null);
  if not coalesce((v_open ->> 'ok')::boolean, false) then
    return jsonb_build_object('ok', false, 'code',
      -- guest_cap (MESITA-7247): the guest would pass their own credit limit.
      -- The 5% fee rewrite (MESITA-7647) had dropped it; it is back.
      case when v_open ->> 'code' in ('place_cap', 'guest_cap') then v_open ->> 'code' else 'in_progress' end);
  end if;
  v_purchase := (v_open ->> 'purchase_id')::uuid;

  update public.wallet_bids
     set status = 'accepting', accepted_place_id = p_place_id, accepted_at = v_now, accepted_bonus_bps = v_bps,
         bonus_cents = v_bonus, purchase_id = v_purchase, updated_at = v_now
   where id = v.id;
  return jsonb_build_object('ok', true, 'status', 'accepting', 'purchase_id', v_purchase, 'bonus_bps', v_bps,
                            'bonus_cents', v_bonus, 'amount_cents', v.amount_cents, 'currency', v.currency,
                            'consumer_id', v.consumer_id, 'card_pm_id', v.card_pm_id, 'livemode', v.livemode);
end;
$function$;
comment on function public.wallet_bid_accept_open(uuid, uuid, text) is
  'MESITA-6542: the first step of a place''s Accept, under the bid''s row lock, which is what makes the win atomic: two places pressing together are served one after the other, and the second reads taken. The bid must be live, before expires_at and sent to p_place_id, and the place must not have answered it already (MESITA-7662: passed after Not now, card_declined after the guest''s bank refused the card there). The bonus is the bid''s own (wallet_bid_bonus_bps: fixed for a bid of MESITA-7662), in whole units of the bid''s currency rounded down; the fee is 5% of the price (MESITA-7647), stored as application_fee_cents and taken by the bid''s charge when money_config.collect_fee is on (MESITA-6768). Opens the wallet_purchases row (voucher bid) through wallet_open_purchase, which refuses place_cap when the place''s room is less than the full credit. Then the bid reads accepting, naming the place, the bonus and the purchase. Charges nothing. Answers { ok, status: accepting, purchase_id, bonus_bps, bonus_cents, amount_cents, currency, consumer_id, card_pm_id, livemode } (replay: true for the same place again) or { ok: false, code: no_account | not_found | taken | expired | cancelled | failed | passed | card_declined | currency_mismatch | place_off | place_cap | guest_cap | in_progress }. Called by business-bid-accept. Service role only.';

-- ── Not now ─────────────────────────────────────────────────────────────────

create or replace function public.wallet_bid_decline(p_bid_id uuid, p_place_id uuid, p_by uuid default null)
 returns jsonb
 language plpgsql
 security definer
 set search_path to pg_catalog, public, pg_temp
as $function$
declare
  v public.wallet_bids;
  v_now timestamptz := now();
  v_answer text;
  v_sent boolean;
begin
  select * into v from public.wallet_bids where id = p_bid_id for update;
  if found then
    select true, bp.answer into v_sent, v_answer
      from public.wallet_bid_places bp where bp.bid_id = p_bid_id and bp.place_id = p_place_id;
  end if;
  if not coalesce(v_sent, false) then
    return jsonb_build_object('ok', false, 'code', 'not_found');
  end if;
  if v_answer = 'not_now' then
    return jsonb_build_object('ok', true, 'status', 'not_now', 'replay', true);
  end if;
  if v.status in ('accepting', 'accepted') then
    return jsonb_build_object('ok', false, 'code',
      case when v.accepted_place_id = p_place_id then 'in_progress' else 'taken' end);
  end if;
  if v.status = 'live' and v.expires_at <= v_now then
    update public.wallet_bids set status = 'expired', ended_at = v_now, updated_at = v_now where id = v.id;
    return jsonb_build_object('ok', false, 'code', 'expired');
  end if;
  if v.status <> 'live' then
    return jsonb_build_object('ok', false, 'code', v.status);
  end if;
  if v_answer is null then
    update public.wallet_bid_places
       set answer = 'not_now', answered_at = v_now, answered_by = p_by
     where bid_id = p_bid_id and place_id = p_place_id;
  end if;
  -- Every place has answered: the guest does not wait out the clock.
  if not exists (select 1 from public.wallet_bid_places where bid_id = p_bid_id and answer is null) then
    update public.wallet_bids
       set status = 'expired', failure_code = 'no_place_left', ended_at = v_now, updated_at = v_now
     where id = v.id;
    return jsonb_build_object('ok', true, 'status', 'not_now', 'bid_status', 'expired');
  end if;
  return jsonb_build_object('ok', true, 'status', 'not_now', 'bid_status', 'live');
end;
$function$;
revoke all on function public.wallet_bid_decline(uuid, uuid, uuid) from public, anon, authenticated;
grant execute on function public.wallet_bid_decline(uuid, uuid, uuid) to service_role;
comment on function public.wallet_bid_decline(uuid, uuid, uuid) is
  'MESITA-7662: a place answers Not now to a live bid sent to it, under the bid''s row lock. Final for that place on that bid: wallet_bid_accept_open then answers passed. When no place is left unanswered the bid ends at once as expired with failure_code no_place_left, so the guest is told without waiting out the clock; nothing was charged. Answers { ok, status: not_now, bid_status: live | expired } (replay: true for a second press) or { ok: false, code: not_found | taken | in_progress | expired | cancelled | failed }. Called by business-bid-decline. Service role only.';

-- ── The minute cron ─────────────────────────────────────────────────────────

create or replace function public.wallet_bids_expire()
 returns jsonb
 language plpgsql
 security definer
 set search_path to pg_catalog, public, pg_temp
as $function$
declare
  v_expired integer;
  v_accepted integer;
  v_failed integer := 0;
  v_reopened integer := 0;
  r record;
begin
  -- MESITA-6591: a place-side release never fails the bid. MESITA-6765: nor
  -- does a purchase the settle cron gave up on unpaid.
  update public.wallet_bids b
     set status = case when b.expires_at <= now() then 'expired' else 'live' end,
         accepted_place_id = null, accepted_at = null, accepted_bonus_bps = null, bonus_cents = null,
         purchase_id = null, failure_code = null,
         ended_at = case when b.expires_at <= now() then now() end, updated_at = now()
    from public.wallet_purchases p
   where b.status = 'accepting' and p.id = b.purchase_id and p.paid_at is null
     and ((p.status = 'failed' and p.stripe_error like 'bid_place:%') or p.status = 'needs_review');
  update public.wallet_bids set status = 'expired', ended_at = now(), updated_at = now()
   where status = 'live' and expires_at <= now();
  get diagnostics v_expired = row_count;
  -- A live bid whose guest closed their account (consumer_id set null) is
  -- taken back: no place can win it (wallet_bid_accept_open), so no place
  -- should read it live.
  update public.wallet_bids set status = 'cancelled', ended_at = now(), updated_at = now()
   where status = 'live' and consumer_id is null;
  with won as (
    update public.wallet_bids b set status = 'accepted', ended_at = now(), updated_at = now()
      from public.wallet_purchases p
     where b.status = 'accepting' and p.id = b.purchase_id
       and (p.status in ('paid', 'refunded', 'partly_refunded') or (p.status = 'needs_review' and p.paid_at is not null))
    returning b.id, b.accepted_place_id
  ), marked as (
    -- MESITA-7662: the winner's answer, as wallet_bid_accept_close writes it.
    update public.wallet_bid_places bp set answer = 'accepted', answered_at = now()
      from won where bp.bid_id = won.id and bp.place_id = won.accepted_place_id and bp.answer is null
    returning 1
  )
  select count(*) into v_accepted from won;
  -- MESITA-7662: a purchase the guest's card failed ends that place's
  -- Accept; the bid goes back to live for the others, or fails when none is
  -- left (internal.wallet_bid_card_declined).
  for r in
    select b.id, coalesce(b.failure_code, 'charge_' || p.status) as code
      from public.wallet_bids b
      join public.wallet_purchases p on p.id = b.purchase_id
     where b.status = 'accepting' and p.status in ('failed', 'expired')
       for update of b
  loop
    if internal.wallet_bid_card_declined(r.id, r.code) = 'failed' then
      v_failed := v_failed + 1;
    else
      v_reopened := v_reopened + 1;
    end if;
  end loop;
  return jsonb_build_object('expired', v_expired, 'accepted', v_accepted, 'failed', v_failed, 'reopened', v_reopened);
end;
$function$;
comment on function public.wallet_bids_expire() is
  'The bids'' minute cron (job expire-bids). In order: an accepting bid whose purchase was released place-side, or given up unpaid, goes back to live (expired past its time); a live bid past its time is expired; a live bid whose guest closed their account is cancelled; an accepting bid whose purchase was paid is accepted and its place''s answer reads accepted; an accepting bid whose purchase the guest''s card failed loses that place only (MESITA-7662: back to live for the others, failed when none is left). Answers the counts.';
