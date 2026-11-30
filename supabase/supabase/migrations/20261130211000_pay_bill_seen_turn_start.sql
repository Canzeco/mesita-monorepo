-- MESITA-5271: whose turn it is. A watched side's silence counts from its last
-- poll or from the bill's last change (send, edit, accept, receive), whichever
-- is later. Before this, a guest who locked the phone while the waiter typed was
-- read as gone the moment the bill was sent. The limits are the caller's: the
-- waiter's poll judges the guest (180 s), the guest's poll the waiter (60 s).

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
  a public.guest_pay_attempts;
  other_at timestamptz;
begin
  if p_side not in ('guest', 'waiter') then
    return jsonb_build_object('ok', false, 'code', 'bad_request');
  end if;
  -- One stamp per side every ten seconds at most (MESITA-5236 E8).
  if p_side = 'guest' then
    update public.pay_bills set guest_seen_at = p_now
     where id = p_bill_id and (guest_seen_at is null or guest_seen_at < p_now - interval '10 seconds');
  else
    update public.pay_bills set waiter_seen_at = p_now
     where id = p_bill_id and (waiter_seen_at is null or waiter_seen_at < p_now - interval '10 seconds');
  end if;
  select * into b from public.pay_bills where id = p_bill_id;
  if not found then return jsonb_build_object('ok', false, 'code', 'gone'); end if;
  if b.status not in ('open', 'sent', 'declined', 'accepted') or b.ended_by is not null or b.left_by is not null then
    return jsonb_build_object('ok', true, 'left', null, 'deadline_passed', false);
  end if;
  if b.status = 'accepted' then
    select * into a from public.guest_pay_attempts where id = b.attempt_id;
    -- Paid, released or a payment going through: nothing to end here.
    if a.status not in ('opening', 'due') or a.charging_at is not null then
      return jsonb_build_object('ok', true, 'left', null, 'deadline_passed', false);
    end if;
  end if;
  if b.deadline_at <= p_now then
    return jsonb_build_object('ok', true, 'left', null, 'deadline_passed', true,
      'status', b.status, 'attempt_id', b.attempt_id);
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
  -- A side's silence counts from its last poll or from the bill's last change,
  -- whichever is later (MESITA-5271): a guest who locked the phone while the
  -- waiter typed is not "gone" the moment the bill is sent; their turn starts there.
  other_at := greatest(coalesce(case when p_side = 'guest' then b.waiter_seen_at else b.guest_seen_at end, b.updated_at), b.updated_at);
  if other_at < p_now - make_interval(secs => p_gone_seconds) then
    return jsonb_build_object('ok', true, 'left', case when p_side = 'guest' then 'waiter' else 'guest' end,
      'deadline_passed', false, 'status', b.status, 'attempt_id', b.attempt_id);
  end if;
  return jsonb_build_object('ok', true, 'left', null, 'deadline_passed', false);
end;
$function$;
revoke all on function public.pay_bill_seen(uuid, text, integer, timestamptz) from public, anon, authenticated;
grant execute on function public.pay_bill_seen(uuid, text, integer, timestamptz) to service_role;
