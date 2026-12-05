-- MESITA-5762 (Genesis M3, point 24) — a guest cannot start more Pay Bill
-- checkouts in an hour than the limit allows.
--
-- pay_bill_open is the one door that writes a new bill row (the waiter's scan
-- and "Send again" both reach it through service-bill-open). Just before it
-- inserts, it now takes a slot of the named limit
-- 'pay_bill_checkouts_per_guest_hour' (MESITA-5708, app_limits: Pato's number,
-- 10 an hour to start) for the guest. Past the number it answers
-- {ok: false, code: 'checkout_limit', retry_at} and writes no bill, so no
-- credit is held; limit_take logs the hit in app_limit_hits.
--
-- The take sits after the two reads that pick up a bill already running (an
-- accepted one, or this place's live ticket): re-opening a live bill takes no
-- slot. It runs in the open's own transaction, under pay_bill_lock, so a slot
-- taken by an open that then fails is given back with it.
--
-- The two fixed per-guest caps (10 an hour at one place, 20 an hour anywhere)
-- are gone: the named limit is the one per-guest count, so the number Pato
-- edits is the number that holds. The per-place cap (300 an hour) stays.
--
-- Replaces the body from 20261204130000_bills_one_row.sql; same signature,
-- same grants. Idempotent: create or replace.

create or replace function public.pay_bill_open(
  p_code_hash text, p_again_bill_id uuid, p_place_id uuid, p_currency text, p_livemode boolean, p_key_hash text,
  p_now timestamptz default now())
returns jsonb language plpgsql security definer set search_path = public as $$
declare
  v_consumer uuid;
  b public.pay_bills;
  v_scanned timestamptz;
  v_deadline timestamptz;
  v_take jsonb;
begin
  if p_again_bill_id is not null then
    select * into b from public.pay_bills where id = p_again_bill_id and place_id = p_place_id and livemode = p_livemode;
    if not found or b.not_mine or b.created_at < p_now - interval '3 hours' then
      return jsonb_build_object('ok', false, 'code', 'code_gone');
    end if;
    if b.status in ('accepted', 'paid') then
      return jsonb_build_object('ok', false, 'code', 'not_over');
    end if;
    v_consumer := b.consumer_id;
  else
    select consumer_id, case when draft_at > p_now - interval '15 seconds' then scanned_at end
      into v_consumer, v_scanned
      from public.pay_codes
     where (token_hash = p_code_hash and expires_at > p_now)
        or (prev_token_hash = p_code_hash and prev_until > p_now);
    if v_consumer is null then
      return jsonb_build_object('ok', false, 'code', 'code_gone');
    end if;
  end if;

  perform public.pay_bill_lock(v_consumer);
  -- The waiter lost the page of a bill the guest accepted: the rescan is that
  -- bill, still waiting for Received (MESITA-4831).
  select * into b from public.pay_bills
   where consumer_id = v_consumer and place_id = p_place_id and livemode = p_livemode
     and status = 'accepted' and ended_by is null and left_by is null
     and (deadline_at > p_now or charging_at is not null)
   order by updated_at desc limit 1;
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
  if (select count(*) from public.pay_bills where place_id = p_place_id
        and created_at > p_now - interval '1 hour') >= 300 then
    return jsonb_build_object('ok', false, 'code', 'too_many');
  end if;
  -- MESITA-5762: a new checkout takes one slot of the guest's hourly limit.
  v_take := public.limit_take('pay_bill_checkouts_per_guest_hour', v_consumer::text);
  if v_take->>'ok' = 'false' then
    return jsonb_build_object('ok', false, 'code', 'checkout_limit', 'retry_at', v_take->'retry_at');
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
end $$;

comment on function public.pay_bill_open(text, uuid, uuid, text, boolean, text, timestamptz) is
  'MESITA-4823 · MESITA-5762 The waiter opens a bill from the guest''s QR or a bill that ended: an accepted or live bill of this guest at this place is answered again and takes nothing; a new one takes a slot of pay_bill_checkouts_per_guest_hour (limit_take) and is refused checkout_limit past it, writing no bill. service_role only.';
