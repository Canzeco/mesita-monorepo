-- MESITA-6545 — A4: a place's team gets three pushes per bid.
--
-- Pato, 2026-12-09: the owner's alert for a bid is a phone notification. For
-- each bid sent to a place, every live seat of that place with "New bid" on
-- (place_members.notify, _shared/business/team-push.ts) gets three pushes
-- while the bid is live:
--
--   stage 1  at the start                 "New bid · MX$1,000 at 100% · 40 minutes"
--   stage 2  halfway down the fall        "Bid now at 60% · MX$1,600 credit"
--            (bonus <= start - (start - floor) / 2: 60% with the defaults,
--            minute 20)
--   stage 3  in the last 10 minutes       "Last 10 minutes: MX$1,000 at 40%"
--
-- Nothing is pushed once the bid is accepting, accepted, expired, cancelled
-- or failed. The stages come from the bid's own numbers, never hardcoded.
--
-- The SQL here is the ledger and the clock; the sender is the Edge Function
-- cron-bid-pushes (_shared/wallet/bid-team-push.ts), called every minute by
-- the pg_cron job push-bids:
--
--   1. wallet_bid_team_pushes: one row per (bid, place, stage), so a push is
--      sent once. It holds no token, no amount and no person. outcome is
--      terminal: sent · no_device (nobody of the team could be told; not
--      retried) · skipped_lower_stage (a late tick found a higher stage due,
--      so a stale "New bid" never follows the 60% push).
--   2. wallet_bid_team_stage_due(...): the highest stage due at an instant.
--      Twin of bidTeamStageDue in bid-team-push.ts.
--   3. wallet_bid_team_push_claim(bid, place, stage): takes one try (at most
--      3), only while the bid is live and before its time, the place was
--      named, and the stage is the one due now. The primary key and ON
--      CONFLICT stop two callers from both taking it; an open claim younger
--      than 2 minutes is held.
--   4. wallet_bid_team_push_done(bid, place, stage, outcome): sent or
--      no_device close the row; released gives the claim back (the try
--      stays counted).
--   5. wallet_bid_team_pushes_due(livemode, limit): what is owed now, the
--      highest due stage per bid and place; lower stages never sent are
--      written skipped_lower_stage.
--   6. The cron job push-bids, every minute, through internal.cron_http_post.
--      Its command calls out only while the `bids` flag is on and a live bid
--      exists, so with the flag off (production today) it makes no request.
--
-- Purely additive: one new table, four new functions, one new cron job.
--
-- KILL SWITCHES. 1: the admin console's notification switch bid_team
-- (app_config.notifications_config) stops every send at the next tick.
-- 2: a forward migration with select cron.unschedule('push-bids'). A file
-- revert does NOT unschedule the job.
--
-- ROLLBACK (a forward migration): select cron.unschedule('push-bids');
-- drop function public.wallet_bid_team_pushes_due(boolean, integer),
-- public.wallet_bid_team_push_done(uuid, uuid, smallint, text),
-- public.wallet_bid_team_push_claim(uuid, uuid, smallint),
-- public.wallet_bid_team_stage_due(timestamptz, integer, integer, integer, timestamptz, timestamptz);
-- drop table public.wallet_bid_team_pushes; then delete the Edge Function
-- (supabase functions delete cron-bid-pushes, memory: it can need two passes)
-- with its config.toml block and its line in _shared/core/internal.ts.

-- ── 1. The ledger ──────────────────────────────────────────────────────────

create table if not exists public.wallet_bid_team_pushes (
  bid_id uuid not null references public.wallet_bids(id) on delete cascade,
  place_id uuid not null references public.places(id) on delete cascade,
  stage smallint not null check (stage between 1 and 3),
  attempts integer not null default 0 check (attempts between 0 and 3),
  claimed_at timestamptz,
  outcome text check (outcome in ('sent', 'no_device', 'skipped_lower_stage')),
  closed_at timestamptz,
  created_at timestamptz not null default now(),
  primary key (bid_id, place_id, stage),
  constraint wallet_bid_team_pushes_closed check ((outcome is null) = (closed_at is null))
);
create index if not exists wallet_bid_team_pushes_place_idx on public.wallet_bid_team_pushes (place_id);
alter table public.wallet_bid_team_pushes enable row level security;
revoke all on public.wallet_bid_team_pushes from public, anon, authenticated;
grant select, insert, update, delete on public.wallet_bid_team_pushes to service_role;
comment on table public.wallet_bid_team_pushes is
  'MESITA-6545: the team pushes of a bid, one row per (bid, place, stage): 1 at the start, 2 halfway down the fall (60% with the defaults), 3 in the last 10 minutes. attempts counts tries (at most 3); claimed_at holds a try for 2 minutes; outcome is terminal: sent, no_device (nobody of the team could be told, not retried) or skipped_lower_stage (a higher stage was already due). Holds no token, amount or person. Written only by wallet_bid_team_push_claim, wallet_bid_team_push_done and wallet_bid_team_pushes_due. EF-only.';

-- ── 2. The stage due at an instant ─────────────────────────────────────────

create or replace function public.wallet_bid_team_stage_due(
  p_created_at timestamptz, p_start_bps integer, p_floor_bps integer, p_decay_bps_per_min integer,
  p_expires_at timestamptz, p_at timestamptz)
 returns smallint
 language sql
 immutable
 set search_path to pg_catalog, public, pg_temp
as $function$
  select case
    when p_expires_at - p_at <= interval '10 minutes' then 3
    when public.wallet_bid_bonus_bps(p_created_at, p_start_bps, p_floor_bps, p_decay_bps_per_min, p_at)
         <= p_start_bps - (p_start_bps - p_floor_bps) / 2 then 2
    else 1
  end::smallint;
$function$;
revoke all on function public.wallet_bid_team_stage_due(timestamptz, integer, integer, integer, timestamptz, timestamptz) from public, anon, authenticated;
grant execute on function public.wallet_bid_team_stage_due(timestamptz, integer, integer, integer, timestamptz, timestamptz) to service_role;
comment on function public.wallet_bid_team_stage_due(timestamptz, integer, integer, integer, timestamptz, timestamptz) is
  'MESITA-6545: the highest team-push stage due for a bid at p_at: 3 when 10 minutes or less are left, else 2 when the bonus (wallet_bid_bonus_bps) is at or under start - (start - floor) / 2 (integer division: 60% with the defaults, minute 20), else 1. Twin of bidTeamStageDue in _shared/wallet/bid-team-push.ts. Service role only.';

-- ── 3. The claim ───────────────────────────────────────────────────────────

-- No row lock on the bid: the claim never changes it, and the primary key
-- with ON CONFLICT decides between two callers.
create or replace function public.wallet_bid_team_push_claim(p_bid_id uuid, p_place_id uuid, p_stage smallint)
 returns boolean
 language plpgsql
 security definer
 set search_path to pg_catalog, public, pg_temp
as $function$
declare
  v public.wallet_bids;
  v_taken boolean;
begin
  if p_stage is null or p_stage not between 1 and 3 then
    return false;
  end if;
  select * into v from public.wallet_bids where id = p_bid_id;
  if not found or v.status <> 'live' or v.expires_at <= now() then
    return false;
  end if;
  if not exists (select 1 from public.wallet_bid_places where bid_id = p_bid_id and place_id = p_place_id) then
    return false;
  end if;
  if public.wallet_bid_team_stage_due(v.created_at, v.start_bps, v.floor_bps, v.decay_bps_per_min, v.expires_at, now())
     <> p_stage then
    return false;
  end if;
  insert into public.wallet_bid_team_pushes as t (bid_id, place_id, stage, attempts, claimed_at)
  values (p_bid_id, p_place_id, p_stage, 1, now())
  on conflict (bid_id, place_id, stage) do update
     set attempts = t.attempts + 1, claimed_at = now()
   where t.outcome is null
     and t.attempts < 3
     and (t.claimed_at is null or t.claimed_at < now() - interval '2 minutes')
  returning true into v_taken;
  return coalesce(v_taken, false);
end;
$function$;
revoke all on function public.wallet_bid_team_push_claim(uuid, uuid, smallint) from public, anon, authenticated;
grant execute on function public.wallet_bid_team_push_claim(uuid, uuid, smallint) to service_role;
comment on function public.wallet_bid_team_push_claim(uuid, uuid, smallint) is
  'MESITA-6545: takes one try at a bid''s team push for one place and stage. False unless the bid is live and before expires_at, the place was named on it, p_stage is the stage due now (wallet_bid_team_stage_due), and the row is not closed (outcome), not out of tries (3) and not held by a claim younger than 2 minutes. Of two callers at once one gets true. Called by cron-bid-pushes. Service role only.';

-- ── 4. Writing down how it went ────────────────────────────────────────────

create or replace function public.wallet_bid_team_push_done(
  p_bid_id uuid, p_place_id uuid, p_stage smallint, p_outcome text)
 returns boolean
 language plpgsql
 security definer
 set search_path to pg_catalog, public, pg_temp
as $function$
declare
  v_found boolean;
begin
  if p_outcome in ('sent', 'no_device') then
    update public.wallet_bid_team_pushes
       set outcome = p_outcome, closed_at = now(), claimed_at = null
     where bid_id = p_bid_id and place_id = p_place_id and stage = p_stage and outcome is null
    returning true into v_found;
  elsif p_outcome = 'released' then
    update public.wallet_bid_team_pushes
       set claimed_at = null
     where bid_id = p_bid_id and place_id = p_place_id and stage = p_stage and outcome is null
    returning true into v_found;
  else
    return false;
  end if;
  return coalesce(v_found, false);
end;
$function$;
revoke all on function public.wallet_bid_team_push_done(uuid, uuid, smallint, text) from public, anon, authenticated;
grant execute on function public.wallet_bid_team_push_done(uuid, uuid, smallint, text) to service_role;
comment on function public.wallet_bid_team_push_done(uuid, uuid, smallint, text) is
  'MESITA-6545: after a claimed try. p_outcome sent (Expo took it for a device) or no_device (nobody of the team could be told) closes the row for good; released gives the claim back for the next tick, the try still counted. A closed row is not changed. Answers whether a row moved. Called by cron-bid-pushes. Service role only.';

-- ── 5. What is owed now ────────────────────────────────────────────────────

create or replace function public.wallet_bid_team_pushes_due(p_livemode boolean, p_limit integer default 200)
 returns table (bid_id uuid, place_id uuid, stage smallint)
 language plpgsql
 security definer
 set search_path to pg_catalog, public, pg_temp
as $function$
#variable_conflict use_column
begin
  -- The lower stages a late tick passed over are closed first, so they are
  -- never sent after a higher one.
  insert into public.wallet_bid_team_pushes as t (bid_id, place_id, stage, attempts, outcome, closed_at)
  select b.id, bp.place_id, s.stage::smallint, 0, 'skipped_lower_stage', now()
    from public.wallet_bids b
    join public.wallet_bid_places bp on bp.bid_id = b.id
    cross join lateral generate_series(1,
      public.wallet_bid_team_stage_due(b.created_at, b.start_bps, b.floor_bps, b.decay_bps_per_min, b.expires_at, now()) - 1
    ) as s(stage)
   where b.status = 'live' and b.expires_at > now() and b.livemode = p_livemode
  on conflict on constraint wallet_bid_team_pushes_pkey do nothing;

  return query
  with live as (
    select b.id as bid_id, bp.place_id, b.created_at,
           public.wallet_bid_team_stage_due(b.created_at, b.start_bps, b.floor_bps, b.decay_bps_per_min, b.expires_at, now()) as stage
      from public.wallet_bids b
      join public.wallet_bid_places bp on bp.bid_id = b.id
     where b.status = 'live' and b.expires_at > now() and b.livemode = p_livemode
  )
  select l.bid_id, l.place_id, l.stage
    from live l
   where not exists (
     select 1 from public.wallet_bid_team_pushes t
      where t.bid_id = l.bid_id and t.place_id = l.place_id and t.stage = l.stage
        and (t.outcome is not null or t.attempts >= 3 or t.claimed_at >= now() - interval '2 minutes'))
   order by l.created_at, l.bid_id, l.place_id
   limit greatest(coalesce(p_limit, 200), 0);
end;
$function$;
revoke all on function public.wallet_bid_team_pushes_due(boolean, integer) from public, anon, authenticated;
grant execute on function public.wallet_bid_team_pushes_due(boolean, integer) to service_role;
comment on function public.wallet_bid_team_pushes_due(boolean, integer) is
  'MESITA-6545: the team pushes owed now for bids of p_livemode: for each live bid before its time and each place it was sent to, the highest stage due (wallet_bid_team_stage_due), unless its row is closed, out of tries or held by a fresh claim. Lower stages never sent are first written skipped_lower_stage (ON CONFLICT DO NOTHING). Oldest bid first, at most p_limit rows. Called by cron-bid-pushes. Service role only.';

-- ── 6. The cron job ────────────────────────────────────────────────────────

select cron.unschedule('push-bids')
where exists (select 1 from cron.job where jobname = 'push-bids');

-- The command's own WHERE is the gate: no request while the `bids` flag is
-- off or no bid is live. It reads wallet_bids directly, never the due list,
-- so the gate writes nothing.
select cron.schedule(
  'push-bids',
  '* * * * *',
  $$
  select internal.cron_http_post(
    job := 'push-bids',
    url := 'https://yjalywfzdelacdzccpgb.supabase.co/functions/v1/cron-bid-pushes',
    headers := jsonb_build_object(
      'Content-Type', 'application/json',
      'Authorization', 'Bearer ' || (
        select decrypted_secret from vault.decrypted_secrets
        where name = 'scheduler_service_role_key'
      ),
      'X-Internal-Caller', 'pg_cron'
    ),
    body := '{}'::jsonb,
    timeout_milliseconds := 50000
  )
  where (select feature_flags->'bids' from public.app_config where id = 1) = 'true'::jsonb
    and exists (select 1 from public.wallet_bids where status = 'live' and expires_at > now());
  $$
);

do $$
begin
  if not exists (select 1 from cron.job where jobname = 'push-bids' and schedule = '* * * * *' and active) then
    raise exception 'MESITA-6545: the push-bids cron job is missing after apply';
  end if;
end $$;
