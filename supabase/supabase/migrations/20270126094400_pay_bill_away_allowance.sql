-- MESITA-5940 — a locked phone does not end a checkout.
--
-- Both screens read the bill every 5 s only while they are on screen, so a
-- waiter who locked the phone for 15 s, or a guest who switched apps for 30 s,
-- ended the checkout (MESITA-5823's graces). Now the screen says so as it goes:
-- when the page (or the app) leaves the screen with a live bill, it sends one
-- "away" read, and pay_bill_away stamps that side's away_until = now + the lock
-- allowance (AWAY_SECONDS, 45 s, _shared/wallet/money-config.ts, passed in as
-- p_seconds). A side's silence counts from the latest of its last read, the
-- bill's last change and its away_until, so a locked phone has the allowance
-- PLUS its grace: the waiter 45 + 15 = 60 s, the guest 45 + 30 = 75 s. A phone
-- that dies without saying so (no away read) still has only its grace.
--
-- away_until is never cleared: it runs out by itself, so a late away read
-- racing a fresh visible read can only give the allowance, never take it.
--
-- Additive and safe on live data: two nullable columns (null = no allowance,
-- the old rule), one new service-role function, and pay_bill_seen recreated
-- with the same name, arguments and grants; only its silence start reads the
-- new column. The Realtime announce trigger names its columns, so an away
-- stamp tells no topic. The TS twin is otherQuiet in _shared/bills/pay-bill.ts.

alter table public.pay_bills add column if not exists guest_away_until timestamptz;
alter table public.pay_bills add column if not exists waiter_away_until timestamptz;

comment on column public.pay_bills.guest_away_until is
  'MESITA-5940: the guest''s screen left (locked phone, other app) at this time minus the lock allowance; the guest''s silence counts from no earlier than this. Null: no allowance.';
comment on column public.pay_bills.waiter_away_until is
  'MESITA-5940: the waiter''s screen left (locked phone) at this time minus the lock allowance; the waiter''s silence counts from no earlier than this. Null: no allowance.';

-- One away read: stamps the side seen now and excused until now + p_seconds
-- (never earlier than an allowance it already has). Only a running ticket.
create or replace function public.pay_bill_away(
  p_bill_id uuid, p_side text, p_seconds integer, p_now timestamptz default now())
returns jsonb language plpgsql security definer set search_path = public as $$
declare
  v_until timestamptz;
begin
  if p_side not in ('guest', 'waiter') or p_seconds is null or p_seconds < 0 or p_seconds > 120 then
    return jsonb_build_object('ok', false, 'code', 'bad_request');
  end if;
  if p_side = 'guest' then
    update public.pay_bills
       set guest_away_until = greatest(coalesce(guest_away_until, p_now), p_now + make_interval(secs => p_seconds)),
           guest_seen_at = greatest(coalesce(guest_seen_at, p_now), p_now)
     where id = p_bill_id and status in ('open', 'sent', 'declined', 'accepted') and ended_by is null and left_by is null
    returning guest_away_until into v_until;
  else
    update public.pay_bills
       set waiter_away_until = greatest(coalesce(waiter_away_until, p_now), p_now + make_interval(secs => p_seconds)),
           waiter_seen_at = greatest(coalesce(waiter_seen_at, p_now), p_now)
     where id = p_bill_id and status in ('open', 'sent', 'declined', 'accepted') and ended_by is null and left_by is null
    returning waiter_away_until into v_until;
  end if;
  if v_until is null then
    return jsonb_build_object('ok', true, 'away_until', null);
  end if;
  return jsonb_build_object('ok', true, 'away_until', v_until);
end $$;

revoke all on function public.pay_bill_away(uuid, text, integer, timestamptz) from public, anon, authenticated;
grant execute on function public.pay_bill_away(uuid, text, integer, timestamptz) to service_role;

-- pay_bill_seen as MESITA-5823 left it; only other_at also reads away_until.
create or replace function public.pay_bill_seen(
  p_bill_id uuid, p_side text, p_gone_seconds integer default 15, p_now timestamptz default now())
returns jsonb language plpgsql security definer set search_path = public as $$
declare
  b public.pay_bills;
  other_at timestamptz;
begin
  if p_side not in ('guest', 'waiter') then
    return jsonb_build_object('ok', false, 'code', 'bad_request');
  end if;
  -- One stamp per side every five seconds at most (MESITA-5823).
  if p_side = 'guest' then
    update public.pay_bills set guest_seen_at = p_now
     where id = p_bill_id and (guest_seen_at is null or guest_seen_at <= p_now - interval '5 seconds');
  else
    update public.pay_bills set waiter_seen_at = p_now
     where id = p_bill_id and (waiter_seen_at is null or waiter_seen_at <= p_now - interval '5 seconds');
  end if;
  select * into b from public.pay_bills where id = p_bill_id;
  if not found then return jsonb_build_object('ok', false, 'code', 'gone'); end if;
  if b.status not in ('open', 'sent', 'declined', 'accepted') or b.ended_by is not null or b.left_by is not null then
    return jsonb_build_object('ok', true, 'left', null, 'deadline_passed', false);
  end if;
  -- A payment going through (or being ended): nothing to end here.
  if b.status = 'accepted' and (b.charging_at is not null or b.ending_at is not null) then
    return jsonb_build_object('ok', true, 'left', null, 'deadline_passed', false);
  end if;
  if b.deadline_at <= p_now then
    return jsonb_build_object('ok', true, 'left', null, 'deadline_passed', true, 'status', b.status);
  end if;
  -- Before the bill is sent (open, declined) only the waiter is watched.
  if p_side = 'waiter' and b.status in ('open', 'declined') then
    return jsonb_build_object('ok', true, 'left', null, 'deadline_passed', false);
  end if;
  -- A side that already gave its half of the handshake may put the phone away.
  if (p_side = 'waiter' and b.status = 'accepted')
     or (p_side = 'guest' and b.received_version is not distinct from b.version and b.received_version is not null) then
    return jsonb_build_object('ok', true, 'left', null, 'deadline_passed', false);
  end if;
  -- A side's silence counts from its last read, the bill's last change or the
  -- end of its lock allowance (MESITA-5940), whichever is latest.
  other_at := greatest(
    coalesce(case when p_side = 'guest' then b.waiter_seen_at else b.guest_seen_at end, b.updated_at),
    b.updated_at,
    coalesce(case when p_side = 'guest' then b.waiter_away_until else b.guest_away_until end, b.updated_at));
  if other_at <= p_now - make_interval(secs => p_gone_seconds) then
    return jsonb_build_object('ok', true, 'left', case when p_side = 'guest' then 'waiter' else 'guest' end,
      'deadline_passed', false, 'status', b.status);
  end if;
  return jsonb_build_object('ok', true, 'left', null, 'deadline_passed', false);
end $$;

revoke all on function public.pay_bill_seen(uuid, text, integer, timestamptz) from public, anon, authenticated;
grant execute on function public.pay_bill_seen(uuid, text, integer, timestamptz) to service_role;
