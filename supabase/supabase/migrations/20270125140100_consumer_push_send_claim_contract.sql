-- MESITA-5853 — the push claim, after its deploy window.
--
-- MESITA-5638 (20261218110000) keyed consumer_push_sends by the notification
-- row and kept three things for the minutes between that migration and the
-- redeploy of the functions: the two-argument claim, the takeover step inside
-- the per-notification claim, and the index consumer_push_sends_unkeyed_key.
-- Every function on main now calls consumer_push_send_claim(uuid, uuid, text),
-- so they go:
--
--   · Rows written under the old key (notification_id null) are handed to
--     their notification here, once, instead of by the takeover at claim
--     time: each takes the newest Me › Notifications row of its reservation
--     and outcome that no send holds yet. Nothing they hold changes (attempts,
--     sent_at, claimed_at), so an outcome that was sent stays sent. A row with
--     no such notification is left as it is: no claim reads it.
--   · consumer_push_send_claim(uuid, uuid, text) loses the takeover step. That
--     step compared consumer_notifications.created_at (the database's clock)
--     with sent_at (the edge function's clock); it goes with its clock skew.
--     The claim now answers false for a notification row that does not exist.
--   · consumer_push_send_claim(uuid, text) is dropped.
--   · consumer_push_sends_unkeyed_key is dropped.
--   · consumer_push_sends.notification_id references consumer_notifications,
--     on delete cascade: a send is the phone's copy of one notification row
--     and goes when the row goes (an account deletion, a reset). A send whose
--     notification is already gone is deleted first, which is that same rule.
--
-- Idempotent: every step is a no-op the second time.

-- ── Rows from before the send was keyed by notification ─────────────────────
-- consumer_push_sends_unkeyed_key still stands here, so no two of these rows
-- share a reservation and outcome, and no two can take the same notification.

update public.consumer_push_sends s
   set notification_id = (
     select n.id
       from public.consumer_notifications n
      where n.kind = 'reservation'
        and n.payload ->> 'reservation_id' = s.reservation_id::text
        and n.payload ->> 'outcome' = s.outcome
        and not exists (
          select 1 from public.consumer_push_sends t where t.notification_id = n.id
        )
      order by n.created_at desc, n.id desc
      limit 1
   )
 where s.notification_id is null
   and exists (
     select 1
       from public.consumer_notifications n
      where n.kind = 'reservation'
        and n.payload ->> 'reservation_id' = s.reservation_id::text
        and n.payload ->> 'outcome' = s.outcome
        and not exists (
          select 1 from public.consumer_push_sends t where t.notification_id = n.id
        )
   );

-- ── The claim, without the takeover ─────────────────────────────────────────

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
  -- No notification row, no try: a push is the copy of a row that exists.
  if p_notification_id is null or not exists (
    select 1 from public.consumer_notifications n where n.id = p_notification_id
  ) then
    return false;
  end if;

  -- One write takes the try. Two callers arriving together: the second waits
  -- on the row, then sees the first one's claim and changes nothing.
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
  'MESITA-5638: take one of the three tries to push one Me › Notifications row about a reservation. True for one caller only; false when it was sent, is being sent, has no try left, or the row does not exist. Called by _shared/reservations/push.ts.';

revoke all on function public.consumer_push_send_claim(uuid, uuid, text) from public, anon, authenticated;
grant execute on function public.consumer_push_send_claim(uuid, uuid, text) to service_role;

-- ── The claim per reservation and outcome, and its index ────────────────────

-- The guard matches by name, and main's push.ts calls the three-argument
-- claim of the same name. PR #5513 (MESITA-5638) moved the last caller off
-- this overload, and every function on main was redeployed after it merged.
-- contract-drop-ok: #5513
drop function if exists public.consumer_push_send_claim(uuid, text);

drop index if exists public.consumer_push_sends_unkeyed_key;

-- ── A send belongs to its notification row ──────────────────────────────────

delete from public.consumer_push_sends s
 where s.notification_id is not null
   and not exists (
     select 1 from public.consumer_notifications n where n.id = s.notification_id
   );

do $$
begin
  if not exists (
    select 1 from pg_constraint c
     where c.conrelid = 'public.consumer_push_sends'::regclass
       and c.conname = 'consumer_push_sends_notification_id_fkey'
  ) then
    alter table public.consumer_push_sends
      add constraint consumer_push_sends_notification_id_fkey
      foreign key (notification_id) references public.consumer_notifications (id) on delete cascade;
  end if;
end
$$;

comment on column public.consumer_push_sends.notification_id is
  'MESITA-5638: the consumer_notifications row this push is the copy of; the send goes when the row goes (MESITA-5853). Null only on a row written before the send was keyed by notification whose notification no longer exists: no claim reads it.';
