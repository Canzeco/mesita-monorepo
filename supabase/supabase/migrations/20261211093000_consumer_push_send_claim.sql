-- MESITA-5621 — one sender per reservation outcome at a time.
--
-- consumer_push_sends counts how many times a reservation outcome was offered
-- to Expo (three at most) and when one got through. Until now the sender read
-- the row, then wrote it: two callers arriving together both read "not sent"
-- and both sent. The outcome's own run and a device registering at the same
-- moment are two such callers.
--
-- consumer_push_send_claim is the one write that takes a try. It answers true
-- to exactly one caller: the row is locked by the insert-or-update, so the
-- second caller waits, then sees the first one's claim and takes nothing. A
-- claim is held while the push is on its way (claimed_at) and is given back
-- by the sender when Expo refused it. A sender that died holding one loses it
-- after two minutes, so the outcome can still be offered again.
--
-- Additive: one nullable column, one function. Rows written before this have
-- claimed_at null, which reads as "nobody is sending".

alter table public.consumer_push_sends
  add column if not exists claimed_at timestamptz;

comment on column public.consumer_push_sends.claimed_at is
  'MESITA-5621: when a sender took this outcome to send it. Null once Expo refused it; a claim older than two minutes is void.';

comment on table public.consumer_push_sends is
  'MESITA-4938: how many times this reservation outcome was offered to Expo, and when it got through. Tries are taken only by consumer_push_send_claim (MESITA-5621). No token, no amount.';

create or replace function public.consumer_push_send_claim(p_reservation_id uuid, p_outcome text)
returns boolean
language sql
security definer
set search_path = public
as $function$
  with claim as (
    insert into public.consumer_push_sends as s (reservation_id, outcome, attempts, claimed_at)
    values (p_reservation_id, p_outcome, 1, now())
    on conflict (reservation_id, outcome) do update
      set attempts = s.attempts + 1, claimed_at = now()
      where s.sent_at is null
        and s.attempts < 3
        and (s.claimed_at is null or s.claimed_at < now() - interval '2 minutes')
    returning 1
  )
  select exists (select 1 from claim);
$function$;

comment on function public.consumer_push_send_claim(uuid, text) is
  'MESITA-5621: take one of the three tries to push a reservation outcome. True for one caller only; false when it was sent, is being sent, or has no try left. Called by _shared/reservations/push.ts.';

revoke all on function public.consumer_push_send_claim(uuid, text) from public, anon, authenticated;
grant execute on function public.consumer_push_send_claim(uuid, text) to service_role;
