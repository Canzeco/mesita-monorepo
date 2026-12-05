-- MESITA-5723 — one push sender for every event.
--
-- consumer_push_sends was a reservation table: each row named its reservation
-- and outcome, and its claim consumer_push_send_claim(notification_id,
-- reservation_id, outcome) took the same, so no other kind of event could
-- use it. The sender is now _shared/notifications/push.ts, for every event
-- type of the push switches (_shared/notifications/policy.ts), and a send
-- names what it is about in general words:
--
--   · event_type: the switch the push answers to (reservation_made,
--     reservation_finished, reservation_needs_answer, bill_payment_completed…);
--   · subject_id: what the event is about (a reservation's id, a purchase's).
--
-- The send stays keyed by its notification row (notification_id, MESITA-5638):
-- one push per Me › Notifications row.
--
--   · consumer_push_event_claim(p_notification_id, p_event_type, p_subject_id)
--     is the claim the sender calls from now on. Same rule as before: true for
--     one caller, three tries, a claim is void after two minutes, a row that
--     does not exist takes no try. A new name, not an overload of
--     consumer_push_send_claim: two three-argument functions of one name would
--     make every call with untyped literals ambiguous.
--   · Rows written before this keep everything they hold (attempts, sent_at,
--     claimed_at) and are filled with their general key here: subject_id is
--     their reservation, event_type is their outcome's switch. A row sent
--     before is found by its notification_id, so it is not sent again.
--   · consumer_push_send_claim(uuid, uuid, text) stays, for the functions on
--     main during the minutes between this migration and their redeploy
--     (supabase/CLAUDE.md#contract-drops); it now writes the general key too.
--     It, reservation_id and outcome are dropped by a later migration once
--     this deploy is live.
--   · reservation_id and outcome become nullable: a send about a payment has
--     neither. The new claim leaves them empty.
--
-- Additive and idempotent: two nullable columns, two dropped NOT NULLs, one
-- helper, one new function, one replaced function, one backfill that touches
-- only rows with no event type.

alter table public.consumer_push_sends
  add column if not exists event_type text,
  add column if not exists subject_id uuid;

do $$
begin
  if not exists (
    select 1 from pg_constraint c
     where c.conrelid = 'public.consumer_push_sends'::regclass
       and c.conname = 'consumer_push_sends_event_type_check'
  ) then
    alter table public.consumer_push_sends
      add constraint consumer_push_sends_event_type_check
      check (event_type is null or char_length(event_type) between 1 and 60);
  end if;
end
$$;

alter table public.consumer_push_sends alter column reservation_id drop not null;
alter table public.consumer_push_sends alter column outcome drop not null;

comment on column public.consumer_push_sends.event_type is
  'MESITA-5723: the push switch this send answers to (_shared/notifications/policy.ts PUSH_EVENTS).';
comment on column public.consumer_push_sends.subject_id is
  'MESITA-5723: what the event is about: a reservation''s id, a purchase''s id.';
comment on column public.consumer_push_sends.reservation_id is
  'MESITA-4938: the reservation, on sends written by consumer_push_send_claim(uuid, uuid, text). Superseded by subject_id (MESITA-5723); dropped once no deployed function writes it.';
comment on column public.consumer_push_sends.outcome is
  'MESITA-4938: the reservation outcome, on sends written by consumer_push_send_claim(uuid, uuid, text). Superseded by event_type (MESITA-5723); dropped once no deployed function writes it.';
comment on table public.consumer_push_sends is
  'MESITA-4938, MESITA-5723: how many times one Me › Notifications row was offered to Expo, and when it got through. One row per notification (notification_id, MESITA-5638), named by its event type and subject. Tries are taken only by consumer_push_event_claim. No token, no amount.';

-- ── A reservation outcome's switch ──────────────────────────────────────────
-- The same table as reservationEventType in _shared/reservations/push.ts.

create or replace function public.consumer_push_reservation_event(p_outcome text)
returns text
language sql
immutable
set search_path = public
as $function$
  select case
    when p_outcome = 'made' then 'reservation_made'
    when p_outcome in ('confirmed', 'declined', 'unreachable', 'unresolved', 'place_cancelled')
      then 'reservation_finished'
    when p_outcome in ('counter_offer', 'change_proposed') then 'reservation_needs_answer'
    else 'other'
  end;
$function$;

comment on function public.consumer_push_reservation_event(text) is
  'MESITA-5723: the push switch of a reservation outcome, for sends written by the reservation-only claim. Mirrors reservationEventType in _shared/reservations/push.ts.';

revoke all on function public.consumer_push_reservation_event(text) from public, anon, authenticated;
grant execute on function public.consumer_push_reservation_event(text) to service_role;

-- ── Rows from before: their general key ─────────────────────────────────────

update public.consumer_push_sends s
   set event_type = public.consumer_push_reservation_event(s.outcome),
       subject_id = coalesce(s.subject_id, s.reservation_id)
 where s.event_type is null
   and s.outcome is not null;

-- ── The claim, for every event ──────────────────────────────────────────────

create or replace function public.consumer_push_event_claim(
  p_notification_id uuid,
  p_event_type text,
  p_subject_id uuid
)
returns boolean
language plpgsql
security definer
set search_path = public
as $function$
declare
  v_claimed boolean;
begin
  -- No notification row, no try: a push is the copy of a row that exists.
  if p_notification_id is null
     or coalesce(char_length(p_event_type), 0) not between 1 and 60
     or not exists (select 1 from public.consumer_notifications n where n.id = p_notification_id) then
    return false;
  end if;

  -- One write takes the try. Two callers arriving together: the second waits
  -- on the row, then sees the first one's claim and changes nothing. A row
  -- written before (no event type yet) gets its key with its next try.
  with claim as (
    insert into public.consumer_push_sends as s (notification_id, event_type, subject_id, attempts, claimed_at)
    values (p_notification_id, p_event_type, p_subject_id, 1, now())
    on conflict (notification_id) do update
      set attempts = s.attempts + 1,
          claimed_at = now(),
          event_type = coalesce(s.event_type, excluded.event_type),
          subject_id = coalesce(s.subject_id, excluded.subject_id)
      where s.sent_at is null
        and s.attempts < 3
        and (s.claimed_at is null or s.claimed_at < now() - interval '2 minutes')
    returning 1
  )
  select exists (select 1 from claim) into v_claimed;
  return v_claimed;
end;
$function$;

comment on function public.consumer_push_event_claim(uuid, text, uuid) is
  'MESITA-5723: take one of the three tries to push one Me › Notifications row, of any event type. True for one caller only; false when it was sent, is being sent, has no try left, or the row does not exist. Called by _shared/notifications/push.ts.';

revoke all on function public.consumer_push_event_claim(uuid, text, uuid) from public, anon, authenticated;
grant execute on function public.consumer_push_event_claim(uuid, text, uuid) to service_role;

-- ── The reservation-only claim, for main's functions until they redeploy ────

create or replace function public.consumer_push_send_claim(
  p_notification_id uuid,
  p_reservation_id uuid,
  p_outcome text
)
returns boolean
language plpgsql
security definer
set search_path = public
as $function$
declare
  v_claimed boolean;
begin
  if p_notification_id is null or not exists (
    select 1 from public.consumer_notifications n where n.id = p_notification_id
  ) then
    return false;
  end if;

  with claim as (
    insert into public.consumer_push_sends as s
      (notification_id, reservation_id, outcome, event_type, subject_id, attempts, claimed_at)
    values (p_notification_id, p_reservation_id, p_outcome,
            public.consumer_push_reservation_event(p_outcome), p_reservation_id, 1, now())
    on conflict (notification_id) do update
      set attempts = s.attempts + 1, claimed_at = now()
      where s.sent_at is null
        and s.attempts < 3
        and (s.claimed_at is null or s.claimed_at < now() - interval '2 minutes')
    returning 1
  )
  select exists (select 1 from claim) into v_claimed;
  return v_claimed;
end;
$function$;

comment on function public.consumer_push_send_claim(uuid, uuid, text) is
  'MESITA-5638: the reservation-only claim. Superseded by consumer_push_event_claim (MESITA-5723); kept only for functions deployed before it, and dropped once none is live.';

revoke all on function public.consumer_push_send_claim(uuid, uuid, text) from public, anon, authenticated;
grant execute on function public.consumer_push_send_claim(uuid, uuid, text) to service_role;
