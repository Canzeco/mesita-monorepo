-- MESITA-5230 (Pato, 2026-11-29)
--   "Visits must only be saved if the ticket was completed. else don't even save it."
--   "if someone disconnects during handshake, then terminate ticket, send notification, is okay"
--
-- 1. A dropped handshake. Each side's poll stamps when it was last seen
--    (consumer-web-get-pay-code = the guest, visit-web-get-bill = the waiter).
--    When a bill is sent or accepted and the OTHER side has been silent for a
--    minute, and has not yet given its half of the handshake (the guest's
--    "I paid", the waiter's "Guest paid me"), the poll ends the ticket (the EF does it: pay_bill_cancel, or
--    endAttempt for an accepted bill), records who left in left_by, and the
--    guest gets a Me › Notifications row (kind ticket_ended). Both screens say
--    who left. These endings never count toward a suspension
--    (guest_ticket_closures stays wrong codes only).
-- 2. Visits are paid tickets only (_shared/list-visits.ts). The waiter-led flow
--    already writes pay_tabs only at close (pay_guest_insert_closed); the tabs
--    the retired guest-led flow left unpaid (cancelled / expired, all test
--    mode, the newest from 2026-11-18) are deleted with their never-paid
--    (expired) payments. Pato OKs deleting zombie data.

-- ── 1. Who is still there ────────────────────────────────────────────────────
alter table public.pay_bills
  add column if not exists guest_seen_at timestamptz,
  add column if not exists waiter_seen_at timestamptz,
  add column if not exists left_by text check (left_by in ('guest', 'waiter'));

comment on column public.pay_bills.guest_seen_at is 'MESITA-5230: the guest''s last poll of this bill (stamped at most every 2 s).';
comment on column public.pay_bills.waiter_seen_at is 'MESITA-5230: the waiter''s last poll of this bill (stamped at most every 2 s).';
comment on column public.pay_bills.left_by is 'MESITA-5230: the side that went silent mid-handshake, so the ticket ended.';

-- Stamps p_side and says whether the other side is gone. Never ends anything:
-- the EF ends the ticket through the same doors a tap uses.
create or replace function public.pay_bill_seen(
  p_bill_id uuid,
  p_side text,
  p_gone_seconds integer default 60,
  p_now timestamptz default now()
)
 returns jsonb
 language plpgsql
 security definer
 set search_path to 'public'
as $function$
declare
  b public.pay_bills;
  other_at timestamptz;
begin
  if p_side not in ('guest', 'waiter') then
    return jsonb_build_object('ok', false, 'code', 'bad_request');
  end if;
  if p_side = 'guest' then
    update public.pay_bills set guest_seen_at = p_now
     where id = p_bill_id and (guest_seen_at is null or guest_seen_at < p_now - interval '2 seconds');
  else
    update public.pay_bills set waiter_seen_at = p_now
     where id = p_bill_id and (waiter_seen_at is null or waiter_seen_at < p_now - interval '2 seconds');
  end if;
  select * into b from public.pay_bills where id = p_bill_id;
  if not found then return jsonb_build_object('ok', false, 'code', 'gone'); end if;
  if b.status not in ('sent', 'accepted') or b.left_by is not null then
    return jsonb_build_object('ok', true, 'left', null);
  end if;
  -- A side that already gave its half of the handshake may put the phone
  -- away: the guest's "I paid" (accepted) or the waiter's "Guest paid me" on
  -- this version. The other side's tap still closes it.
  if (p_side = 'waiter' and b.status = 'accepted')
     or (p_side = 'guest' and b.received_version is not distinct from b.version and b.received_version is not null) then
    return jsonb_build_object('ok', true, 'left', null);
  end if;
  -- A side never seen since this shipped counts from the bill's last change.
  other_at := coalesce(case when p_side = 'guest' then b.waiter_seen_at else b.guest_seen_at end, b.updated_at);
  if other_at < p_now - make_interval(secs => p_gone_seconds) then
    return jsonb_build_object('ok', true, 'left', case when p_side = 'guest' then 'waiter' else 'guest' end,
      'status', b.status, 'attempt_id', b.attempt_id);
  end if;
  return jsonb_build_object('ok', true, 'left', null);
end;
$function$;

revoke all on function public.pay_bill_seen(uuid, text, integer, timestamptz) from public, anon, authenticated;
grant execute on function public.pay_bill_seen(uuid, text, integer, timestamptz) to service_role;

-- ── 2. The notification ─────────────────────────────────────────────────────
alter table public.consumer_notifications
  drop constraint if exists consumer_notifications_kind_check;
alter table public.consumer_notifications
  add constraint consumer_notifications_kind_check
  check (kind in ('reservation', 'booking', 'credit_ready', 'ticket_ended'));

-- One row per bill, however many polls see the end.
create unique index if not exists consumer_notifications_ticket_ended_key
  on public.consumer_notifications ((payload ->> 'key'))
  where kind = 'ticket_ended';

comment on table public.consumer_notifications is
  'Me › Notifications. Kinds: reservation | booking (a reservation update; payload place_name / place_photo_url, MESITA-942, MESITA-2091), credit_ready (Pending credit turned Available; payload key, place_id, place_name, place_photo_url, amount_cents, currency, ready_at; MESITA-3293) and ticket_ended (a handshake one side left; payload key = bill id, place_id, place_name, place_photo_url, left = guest | waiter, amount_cents, currency; MESITA-5230). EF-only (RLS, no policies). Client roles: no privileges.';

-- ── 3. Unpaid visits are deleted ─────────────────────────────────────────────
do $$
declare
  zombies uuid[];
begin
  select coalesce(array_agg(t.id), '{}') into zombies
    from public.pay_tabs t
   where t.status in ('cancelled', 'expired')
     and not exists (select 1 from public.pay_tabs c where c.parent_tab_id = t.id)
     and not exists (select 1 from public.wallet_entries e where e.tab_id = t.id)
     and not exists (
       select 1 from public.wallet_payments w
        where w.tab_id = t.id
          and (w.status <> 'expired'
               or exists (select 1 from public.wallet_entries e where e.payment_id = w.id)
               or exists (select 1 from public.wallet_refund_attempts r where r.payment_id = w.id)
               or exists (select 1 from public.place_charges pc where pc.payment_id = w.id)
               or exists (select 1 from public.place_fee_lines f where f.payment_id = w.id)
               or exists (select 1 from public.guest_pay_attempts a where a.payment_id = w.id)));

  update public.guest_pay_attempts set tab_id = null where tab_id = any (zombies);
  delete from public.wallet_payments where tab_id = any (zombies);
  delete from public.pay_tabs where id = any (zombies);
  raise notice 'MESITA-5230: deleted % unpaid visits', cardinality(zombies);
end $$;
