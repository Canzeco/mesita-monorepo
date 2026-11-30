-- MESITA-5290: the visit ticket's ten minutes start at the QR scan, not at the
-- waiter's code, so both phones show one live countdown from the scan (Pato:
-- "it's a counter, it must not be frozen").
--
-- pay_guest_codes.scanned_at: when the current scan session began. The waiter's
-- page sends its typing heartbeat (pay_guest_draft_set) from the moment it opens
-- on the guest's QR, at least every 5 s; a heartbeat after 15 s of silence is a
-- new scan. pay_guest_draft_set answers the session's deadline (scan + 10 min).
-- pay_bill_open anchors a new ticket's deadline to a live scan, never less than
-- one minute from the code.

alter table public.pay_guest_codes add column if not exists scanned_at timestamptz;
comment on column public.pay_guest_codes.scanned_at is
  'MESITA-5290: when the current waiter scan of this QR began (the first typing heartbeat after 15 s of silence); the ticket''s ten minutes start here.';

create or replace function public.pay_guest_draft_set(
  p_token_hash text, p_bill_cents integer, p_tip_cents integer, p_step text, p_now timestamptz default now())
 returns jsonb
 language plpgsql
 security definer
 set search_path to 'public'
as $function$
declare
  v_scanned timestamptz;
begin
  update public.pay_guest_codes
     set scanned_at = case when draft_at is null or draft_at < p_now - interval '15 seconds' or scanned_at is null
                           then p_now else scanned_at end,
         draft_bill_cents = p_bill_cents, draft_tip_cents = p_tip_cents, draft_step = p_step, draft_at = p_now
   where (token_hash = p_token_hash and expires_at > p_now)
      or (prev_token_hash = p_token_hash and prev_until > p_now)
  returning scanned_at into v_scanned;
  if not found then return jsonb_build_object('ok', false, 'code', 'code_gone'); end if;
  return jsonb_build_object('ok', true, 'deadline_at', v_scanned + interval '10 minutes');
end;
$function$;
revoke all on function public.pay_guest_draft_set(text, integer, integer, text, timestamptz) from public, anon, authenticated;
grant execute on function public.pay_guest_draft_set(text, integer, integer, text, timestamptz) to service_role;

create or replace function public.pay_bill_open(
  p_code_hash text, p_again_bill_id uuid, p_place_id uuid, p_currency text, p_livemode boolean,
  p_key_hash text, p_now timestamptz default now())
 returns jsonb
 language plpgsql
 security definer
 set search_path to 'public'
as $function$
declare
  v_consumer uuid;
  b public.pay_bills;
  a public.guest_pay_attempts;
  v_scanned timestamptz;
  v_deadline timestamptz;
begin
  if p_again_bill_id is not null then
    select * into b from public.pay_bills where id = p_again_bill_id and place_id = p_place_id and livemode = p_livemode;
    if not found or b.not_mine or b.created_at < p_now - interval '3 hours' then
      return jsonb_build_object('ok', false, 'code', 'code_gone');
    end if;
    if b.status = 'accepted' then
      select * into a from public.guest_pay_attempts where id = b.attempt_id;
      if a.status <> 'released' then
        return jsonb_build_object('ok', false, 'code', 'not_over');
      end if;
    end if;
    v_consumer := b.consumer_id;
  else
    select consumer_id, case when draft_at > p_now - interval '15 seconds' then scanned_at end
      into v_consumer, v_scanned
      from public.pay_guest_codes
     where (token_hash = p_code_hash and expires_at > p_now)
        or (prev_token_hash = p_code_hash and prev_until > p_now);
    if v_consumer is null then
      return jsonb_build_object('ok', false, 'code', 'code_gone');
    end if;
  end if;

  perform public.pay_guest_lock(v_consumer);
  -- The waiter lost the page of a bill the guest accepted: the rescan is that
  -- bill, still waiting for Received (MESITA-4831).
  select pb.* into b from public.pay_bills pb
    join public.guest_pay_attempts ga on ga.id = pb.attempt_id
   where pb.consumer_id = v_consumer and pb.place_id = p_place_id and pb.livemode = p_livemode
     and pb.status = 'accepted' and ga.status in ('opening', 'due')
     and pb.ended_by is null and pb.left_by is null
     and (ga.expires_at > p_now or ga.charging_at is not null)
   order by pb.updated_at desc limit 1;
  if found then
    return jsonb_build_object('ok', true, 'outcome', 'accepted', 'bill_id', b.id);
  end if;
  -- A rescan picks up this place's own live ticket (and its typed bill).
  select * into b from public.pay_bills
   where consumer_id = v_consumer and place_id = p_place_id and livemode = p_livemode
     and status in ('open', 'sent', 'declined') and deadline_at > p_now and not not_mine
     and ended_by is null and left_by is null
   order by updated_at desc limit 1;
  if found then
    return jsonb_build_object('ok', true, 'outcome', 'reused', 'bill_id', b.id);
  end if;
  if (select count(*) from public.pay_bills where consumer_id = v_consumer and place_id = p_place_id
        and created_at > p_now - interval '1 hour') >= 10
     or (select count(*) from public.pay_bills where consumer_id = v_consumer
        and created_at > p_now - interval '1 hour') >= 20
     or (select count(*) from public.pay_bills where place_id = p_place_id
        and created_at > p_now - interval '1 hour') >= 300 then
    return jsonb_build_object('ok', false, 'code', 'too_many');
  end if;
  -- MESITA-5290: the ten minutes run from the scan both phones have been
  -- counting, never less than one minute from now.
  v_deadline := greatest(coalesce(v_scanned, p_now), p_now - interval '9 minutes') + interval '10 minutes';
  insert into public.pay_bills (consumer_id, place_id, livemode, currency, staff_key_hash,
                                deadline_at, expires_at, created_at, updated_at)
  values (v_consumer, p_place_id, p_livemode, lower(p_currency), p_key_hash,
          v_deadline, v_deadline, p_now, p_now)
  returning * into b;
  return jsonb_build_object('ok', true, 'outcome', 'opened', 'bill_id', b.id, 'deadline_at', b.deadline_at);
end;
$function$;
revoke all on function public.pay_bill_open(text, uuid, uuid, text, boolean, text, timestamptz) from public, anon, authenticated;
grant execute on function public.pay_bill_open(text, uuid, uuid, text, boolean, text, timestamptz) to service_role;
