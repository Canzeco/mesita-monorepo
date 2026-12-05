-- MESITA-5823 — a checkout survives a short drop and ends soon after a real
-- one: 30 seconds for the guest, 15 for the waiter, decided by the server.
--
-- Both screens now read the bill every 5 s next to its Realtime topic (the
-- heartbeat: MESITA-5780, MESITA-5812), so pay_bill_seen stamps a side at most
-- every FIVE seconds (was ten): a 15 s grace always sees two heartbeats, and
-- one missed heartbeat (a 5 s drop) cancels nothing. The grace itself stays
-- configuration (money_config, Admin › Offers, MESITA-5715), passed in as
-- p_gone_seconds by _shared/bills/pay-bill.ts; its floor (the stamp plus two
-- heartbeats, MESITA-5614) is SEEN_STAMP_SECONDS in
-- _shared/wallet/money-config.ts, which config-section-money.test.ts pins to
-- the interval below.
--
-- A side is gone once its silence REACHES the grace (was: passed it), the
-- same boundary as otherQuiet/silentSide in pay-bill.ts, so the poll and the
-- one-minute sweep agree to the second.
--
-- Additive: same name, same arguments, same grants; only the throttle, the
-- boundary and the default of p_gone_seconds (the waiter's 15 s default) move.
-- Realtime presence never ends a checkout and is never read here. A bill whose
-- payment is going through (charging_at) or being ended, or that is paid, is
-- never ended by a quiet side (pay_bill_end refuses it too).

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
  -- One stamp per side every five seconds at most (MESITA-5823; was ten,
  -- MESITA-5236 E8). A read that comes exactly five seconds after the last
  -- stamp stamps, so a 5 s heartbeat refreshes the stamp on every beat.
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
  -- Before the bill is sent (open, declined) only the waiter is watched: the
  -- guest locks the phone while the waiter types (MESITA-5236 E5).
  if p_side = 'waiter' and b.status in ('open', 'declined') then
    return jsonb_build_object('ok', true, 'left', null, 'deadline_passed', false);
  end if;
  -- A side that already gave its half of the handshake may put the phone away.
  if (p_side = 'waiter' and b.status = 'accepted')
     or (p_side = 'guest' and b.received_version is not distinct from b.version and b.received_version is not null) then
    return jsonb_build_object('ok', true, 'left', null, 'deadline_passed', false);
  end if;
  -- A side's silence counts from its last read or from the bill's last change,
  -- whichever is later (MESITA-5271).
  other_at := greatest(coalesce(case when p_side = 'guest' then b.waiter_seen_at else b.guest_seen_at end, b.updated_at), b.updated_at);
  if other_at <= p_now - make_interval(secs => p_gone_seconds) then
    return jsonb_build_object('ok', true, 'left', case when p_side = 'guest' then 'waiter' else 'guest' end,
      'deadline_passed', false, 'status', b.status);
  end if;
  return jsonb_build_object('ok', true, 'left', null, 'deadline_passed', false);
end $$;

revoke all on function public.pay_bill_seen(uuid, text, integer, timestamptz) from public, anon, authenticated;
grant execute on function public.pay_bill_seen(uuid, text, integer, timestamptz) to service_role;
