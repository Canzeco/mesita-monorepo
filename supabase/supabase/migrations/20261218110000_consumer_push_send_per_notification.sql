-- MESITA-5638 — one push per Me › Notifications row.
--
-- consumer_push_sends was keyed (reservation_id, outcome), so the second
-- counter_offer or change_proposed on one reservation found the first one's
-- row, read "sent", and was never pushed. A push is the phone's copy of one
-- notification row, so the send is now keyed by that row:
-- consumer_push_sends.notification_id = consumer_notifications.id.
--
--   · consumer_push_send_claim(p_notification_id, p_reservation_id, p_outcome)
--     is the claim the sender calls from now on. Same rule as before (true for
--     one caller, three tries, a claim is void after two minutes), on the new
--     key.
--   · Rows written before this keep everything they hold (attempts, sent_at):
--     nothing is deleted or rewritten here. They have notification_id null.
--     The first claim for a notification of the same reservation and outcome
--     that was written before that row's send (or before the claim a sender
--     still holds on it) takes the row over, so an outcome that was sent
--     before this migration is not sent again. A notification written after
--     that send is a new one and gets its own row, and so does one whose old
--     row was refused by Expo and given back: it starts with three tries.
--   · consumer_push_send_claim(p_reservation_id, p_outcome) stays, for the
--     functions on main during the minutes between this migration and their
--     redeploy (supabase/CLAUDE.md#contract-drops). It writes rows with
--     notification_id null, which the rule above then hands to their
--     notification. It, the takeover and consumer_push_sends_unkeyed_key are
--     dropped by a later migration once this deploy is live.
--
-- Additive and idempotent: one nullable column, one id column, two indexes,
-- one new function, one replaced function. The primary key moves from
-- (reservation_id, outcome) to id; no row changes.

alter table public.consumer_push_sends
  add column if not exists notification_id uuid,
  add column if not exists id uuid not null default gen_random_uuid();

do $$
begin
  -- The old key: the primary key on (reservation_id, outcome), under the name
  -- it was created with, consumer_push_sends_pkey.
  if exists (
    select 1
      from pg_constraint c
     where c.conrelid = 'public.consumer_push_sends'::regclass
       and c.contype = 'p'
       and c.conname = 'consumer_push_sends_pkey'
       and (select array_agg(a.attname::text order by a.attname::text)
              from pg_attribute a
             where a.attrelid = c.conrelid and a.attnum = any (c.conkey))
           = array['outcome', 'reservation_id']
  ) then
    alter table public.consumer_push_sends drop constraint consumer_push_sends_pkey;
  end if;
  if not exists (
    select 1 from pg_constraint c
     where c.conrelid = 'public.consumer_push_sends'::regclass and c.contype = 'p'
  ) then
    alter table public.consumer_push_sends add constraint consumer_push_sends_pkey primary key (id);
  end if;
end
$$;

-- One send per notification row. Nulls (rows from before) do not collide.
create unique index if not exists consumer_push_sends_notification_key
  on public.consumer_push_sends (notification_id);

-- Rows no notification holds yet stay one per reservation and outcome, as
-- they were under the old key.
create unique index if not exists consumer_push_sends_unkeyed_key
  on public.consumer_push_sends (reservation_id, outcome)
  where notification_id is null;

comment on column public.consumer_push_sends.notification_id is
  'MESITA-5638: the consumer_notifications row this push is the copy of. Null on a row written before the send was keyed by notification, until its notification claims it (a sent or held row only).';

comment on table public.consumer_push_sends is
  'MESITA-4938: how many times one Me › Notifications row about a reservation was offered to Expo, and when it got through. One row per notification (notification_id, MESITA-5638). Tries are taken only by consumer_push_send_claim (MESITA-5621). No token, no amount.';

-- ── The claim, per notification ─────────────────────────────────────────────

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
  if p_notification_id is null then
    return false;
  end if;

  -- A row from before the send was keyed by notification: it is this
  -- notification's send when the notification was written before it went out,
  -- or before the claim a sender holds on it. Two callers arriving together:
  -- the second waits on the row, then sees it taken and changes nothing.
  update public.consumer_push_sends s
     set notification_id = p_notification_id
   where s.notification_id is null
     and s.reservation_id = p_reservation_id
     and s.outcome = p_outcome
     and not exists (
       select 1 from public.consumer_push_sends t where t.notification_id = p_notification_id
     )
     and exists (
       select 1 from public.consumer_notifications n
        where n.id = p_notification_id
          and n.created_at <= coalesce(s.sent_at, s.claimed_at)
     );

  with claim as (
    insert into public.consumer_push_sends as s (notification_id, reservation_id, outcome, attempts, claimed_at)
    values (p_notification_id, p_reservation_id, p_outcome, 1, now())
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
  'MESITA-5638: take one of the three tries to push one Me › Notifications row about a reservation. True for one caller only; false when it was sent, is being sent, or has no try left. Called by _shared/reservations/push.ts.';

revoke all on function public.consumer_push_send_claim(uuid, uuid, text) from public, anon, authenticated;
grant execute on function public.consumer_push_send_claim(uuid, uuid, text) to service_role;

-- ── The claim per reservation and outcome, for main's functions until they redeploy ──

create or replace function public.consumer_push_send_claim(p_reservation_id uuid, p_outcome text)
returns boolean
language sql
security definer
set search_path = public
as $function$
  with claim as (
    insert into public.consumer_push_sends as s (reservation_id, outcome, attempts, claimed_at)
    values (p_reservation_id, p_outcome, 1, now())
    on conflict (reservation_id, outcome) where notification_id is null do update
      set attempts = s.attempts + 1, claimed_at = now()
      where s.sent_at is null
        and s.attempts < 3
        and (s.claimed_at is null or s.claimed_at < now() - interval '2 minutes')
    returning 1
  )
  select exists (select 1 from claim);
$function$;

comment on function public.consumer_push_send_claim(uuid, text) is
  'MESITA-5621: the claim per reservation and outcome. Superseded by consumer_push_send_claim(uuid, uuid, text) (MESITA-5638); kept only for functions deployed before it, and dropped once none is live.';

revoke all on function public.consumer_push_send_claim(uuid, text) from public, anon, authenticated;
grant execute on function public.consumer_push_send_claim(uuid, text) to service_role;
