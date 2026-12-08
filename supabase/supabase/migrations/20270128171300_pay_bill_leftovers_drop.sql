-- MESITA-6421 (MESITA-5828 step 2): Pay Bill's leftovers leave the schema.
--
-- Step 1 (MESITA-5828, #6257) removed every reader: consumer-pay-code-get no
-- longer reads pay_codes.draft_* (it answers typing: null; the waiter's digits
-- travel only as the bill topic's `typing` event, MESITA-5812), service-bill-get
-- no longer sends guest_check (every checkout asks "Is this your guest?",
-- MESITA-5727), and service-bill-close refuses a waiter's cancel without a
-- reason. service-bill-type, the last writer of the draft, was retired by
-- MESITA-5824 (#5764, merged 2026-12-05T12:42Z) and its cloud copy deleted.
--
-- 1. pay_bill_open stops reading the draft. Its scan-anchored deadline
--    (MESITA-5290) took scanned_at only while a draft was fresher than 15 s;
--    nothing writes one, so every bill already gets ten minutes from the open.
--    Body copied from 20270126091200_pay_bill_checkout_limit.sql (the live
--    function); only the code lookup and the deadline lines change.
-- 2. pay_code_draft, the RPC that wrote the draft, is dropped.
-- 3. pay_codes loses draft_bill_cents, draft_tip_cents, draft_step, draft_at
--    (their CHECKs go with them).
-- 4. place_settings loses guest_check (the place_payment_settings view that
--    projected it was dropped by 20261203100000).
-- 5. pay_bill_end takes a reason only from the waiter, and only one of the
--    waiter's six (the catalog's WAITER_CANCEL_REASONS): a guest, the timer or
--    a silent side that sends one, or a waiter sending a system key, answers
--    bad_request and ends nothing. With no reason the trigger still stores the
--    derived key. Body copied from 20270126091600_visit_cancel_reason.sql (the
--    live function); only the reason check changes.
--
-- Rollback: re-add the four nullable draft columns and guest_check
-- (boolean not null default false), recreate pay_code_draft from
-- 20261204130000_bills_one_row.sql, pay_bill_open from 20270126091200 and
-- pay_bill_end from 20270126091600. The dropped values were display-only and
-- unread since #6257.

do $lock$ begin
  perform set_config('lock_timeout', '20s', true);
end $lock$;

-- ━━━ 1 ━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━
create or replace function public.pay_bill_open(
  p_code_hash text, p_again_bill_id uuid, p_place_id uuid, p_currency text, p_livemode boolean, p_key_hash text,
  p_now timestamptz default now())
returns jsonb language plpgsql security definer set search_path = pg_catalog, public, pg_temp as $$
declare
  v_consumer uuid;
  b public.pay_bills;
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
    select consumer_id into v_consumer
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
  -- MESITA-5290/6421: the ten minutes run from the scan, which is now.
  v_deadline := p_now + interval '10 minutes';
  insert into public.pay_bills (consumer_id, place_id, livemode, currency, staff_key_hash,
                                deadline_at, expires_at, created_at, updated_at)
  values (v_consumer, p_place_id, p_livemode, lower(p_currency), p_key_hash,
          v_deadline, v_deadline, p_now, p_now)
  returning * into b;
  return jsonb_build_object('ok', true, 'outcome', 'opened', 'bill_id', b.id, 'deadline_at', b.deadline_at);
end $$;

-- ━━━ 2 ━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━
-- contract-drop-ok: unused service-bill-type, its only caller, was retired by #5764 (2026-12-05) and its cloud copy deleted
drop function if exists public.pay_code_draft(text, integer, integer, text, timestamptz);

-- ━━━ 3 ━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━
-- contract-drop-ok: #6257
alter table public.pay_codes drop column if exists draft_bill_cents;
-- contract-drop-ok: #6257
alter table public.pay_codes drop column if exists draft_tip_cents;
-- contract-drop-ok: #6257
alter table public.pay_codes drop column if exists draft_step;
-- contract-drop-ok: #6257
alter table public.pay_codes drop column if exists draft_at;

-- ━━━ 4 ━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━
-- contract-drop-ok: #6257
alter table public.place_settings drop column if exists guest_check;

-- ━━━ 5 ━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━
-- THE ONE DOOR (MESITA-5236): either side's ✕, the timer and a silent side.
-- Open, sent or declined: status cancelled + who. Accepted: its payment row
-- fails (the held credit is free), status expired (timer) or cancelled, with
-- end_reason. Paid, or a payment going through: refused. MESITA-5702: the
-- reason and note are stored with the ending; a blank note is none.
-- MESITA-6421: only the waiter sends a reason, one of their six.
create or replace function public.pay_bill_end(
  p_bill_id uuid, p_by text, p_place_id uuid default null, p_consumer_id uuid default null, p_now timestamptz default now(),
  p_reason text default null, p_note text default null)
returns jsonb language plpgsql security definer set search_path = pg_catalog, public, pg_temp as $$
declare
  b public.pay_bills;
  v_ended text;
  v_left text;
  v_reason text;
  v_note text := nullif(btrim(p_note), '');
begin
  if p_by not in ('guest', 'waiter', 'timer', 'left:guest', 'left:waiter') then
    return jsonb_build_object('ok', false, 'code', 'bad_request');
  end if;
  if (p_reason is not null and (p_by <> 'waiter' or not (p_reason = any (array[
        'not_same_person', 'wrong_amount', 'guest_left', 'technical_problem', 'guest_asked', 'other']))))
     or char_length(v_note) > 140 then
    return jsonb_build_object('ok', false, 'code', 'bad_request');
  end if;
  select * into b from public.pay_bills where id = p_bill_id;
  if not found then return jsonb_build_object('ok', false, 'code', 'gone'); end if;
  if (p_by = 'guest' and b.consumer_id is distinct from p_consumer_id)
     or (p_by = 'waiter' and b.place_id is distinct from p_place_id)
     or (p_place_id is not null and b.place_id is distinct from p_place_id)
     or (p_consumer_id is not null and b.consumer_id is distinct from p_consumer_id) then
    return jsonb_build_object('ok', false, 'code', 'forbidden');
  end if;
  v_ended := case when p_by in ('guest', 'waiter', 'timer') then p_by end;
  v_left := case when p_by like 'left:%' then substr(p_by, 6) end;
  v_reason := case p_by when 'waiter' then 'rejected' when 'timer' then 'expired' else 'cancelled' end;

  perform public.pay_bill_lock(b.consumer_id);
  perform public.wallet_lock(b.consumer_id, b.place_id);
  select * into b from public.pay_bills where id = p_bill_id for update;

  if b.ended_by is not null or b.left_by is not null then
    return jsonb_build_object('ok', true, 'outcome', 'already', 'ended_by', b.ended_by, 'left_by', b.left_by);
  end if;
  if b.status = 'paid' then return jsonb_build_object('ok', false, 'code', 'paid', 'tab_id', b.id); end if;

  if b.status = 'accepted' then
    if b.charging_at is not null then return jsonb_build_object('ok', false, 'code', 'confirming'); end if;
    if p_by = 'timer' and b.deadline_at > p_now then return jsonb_build_object('ok', false, 'code', 'live'); end if;
    if exists (select 1 from public.wallet_payments where bill_id = b.id and paid_at is not null) then
      return jsonb_build_object('ok', false, 'code', 'paid', 'tab_id', b.id);
    end if;
    update public.wallet_payments
       set status = 'failed', stripe_error = coalesce(stripe_error, 'guest_' || v_reason), updated_at = now()
     where bill_id = b.id and paid_at is null and status in ('opening', 'open');
    update public.pay_bills
       set status = case when v_reason = 'expired' then 'expired' else 'cancelled' end, end_reason = v_reason,
           ending_at = coalesce(ending_at, p_now), ended_by = v_ended, left_by = v_left, updated_at = p_now,
           received_version = null, received_at = null, received_key_hash = null,
           cancel_reason = p_reason, cancel_note = v_note
     where id = b.id;
    raise log '[pay-bill] %', jsonb_build_object('bill_id', b.id, 'from', 'accepted', 'to', 'ended', 'reason', v_reason);
    return jsonb_build_object('ok', true, 'outcome', 'ended', 'ended_by', v_ended, 'left_by', v_left, 'status_before', 'accepted');
  end if;

  if b.status in ('cancelled', 'expired') then
    return jsonb_build_object('ok', true, 'outcome', 'already', 'ended_by', b.ended_by, 'left_by', b.left_by);
  end if;
  if p_by = 'timer' and b.deadline_at > p_now then return jsonb_build_object('ok', false, 'code', 'live'); end if;
  -- took_cents stays: "You took $X, give it back" on the waiter's screen.
  update public.pay_bills set status = 'cancelled', ended_by = v_ended, left_by = v_left, updated_at = p_now,
         received_version = null, received_at = null, received_key_hash = null,
         cancel_reason = p_reason, cancel_note = v_note
   where id = b.id;
  return jsonb_build_object('ok', true, 'outcome', 'ended', 'ended_by', v_ended, 'left_by', v_left, 'status_before', b.status);
end $$;

revoke all on function public.pay_bill_end(uuid, text, uuid, uuid, timestamptz, text, text) from public, anon, authenticated;
grant execute on function public.pay_bill_end(uuid, text, uuid, uuid, timestamptz, text, text) to service_role;
