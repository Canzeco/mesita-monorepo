-- MESITA-6304 — waiter codes go for good (Pato, 2026-12-02 and again
-- 2026-12-07), step 1 of 2. This PR removes every Edge Function and screen
-- that read them; this migration removes the parts nothing on main reads:
--
--   1. pay_bill_send loses its waiter-code gate (MESITA-5949). The flag
--      waiter_codes was never switched on, so every send already took the
--      path below: same signature, same answers.
--   2. internal.waiter_codes_on() goes with it; nothing else calls it.
--   3. The limit waiter_code_wrong_tries_per_checkout goes from Admin ›
--      Limits. Its hits go too (none were ever logged).
--
-- Step 2 (a follow-up issue, once this deploy is live) drops
-- place_waiter_codes, waiter_code_save / _check / _bills,
-- pay_bills.waiter_code_id and code_tries, Monitor's waiter_name and the
-- cancel reason wrong_code_limit: main's functions still read some of them
-- until this PR deploys (contract-drops, MESITA-5427).
--
-- Safe to run again. Rollback: re-run 20270126094700_pay_bill_send_waiter_code.sql
-- and re-insert the limit row from 20270126090200_app_limits.sql.

create or replace function public.pay_bill_send(
  p_bill_id uuid, p_place_id uuid, p_version integer, p_bill_cents integer, p_tip_cents integer, p_key_hash text,
  p_window_minutes integer default 15, p_now timestamptz default now())
returns jsonb language plpgsql security definer set search_path = public as $$
declare
  b public.pay_bills;
  q jsonb;
  v_other uuid;
begin
  -- p_window_minutes is ignored since MESITA-5236: the ticket's clock is deadline_at.
  select * into b from public.pay_bills where id = p_bill_id;
  if not found then return jsonb_build_object('ok', false, 'code', 'gone'); end if;
  if b.place_id is distinct from p_place_id then return jsonb_build_object('ok', false, 'code', 'forbidden'); end if;
  if coalesce(p_bill_cents, 0) <= 0 or p_bill_cents > 10000000 or coalesce(p_tip_cents, -1) < 0 or p_tip_cents > 10000000 then
    return jsonb_build_object('ok', false, 'code', 'amount_required');
  end if;
  perform public.pay_bill_lock(b.consumer_id);
  select * into b from public.pay_bills where id = p_bill_id for update;
  if b.status in ('accepted', 'paid') then return jsonb_build_object('ok', false, 'code', 'accepted'); end if;
  if b.status = 'cancelled' or b.status = 'expired' or b.not_mine
     or b.ended_by is not null or b.left_by is not null or b.deadline_at <= p_now then
    return jsonb_build_object('ok', false, 'code', 'ended');
  end if;

  if b.version is distinct from p_version then
    -- The same numbers again: the answer to a first tap that got lost.
    if b.version = p_version + 1 and b.status = 'sent' and b.bill_cents = p_bill_cents and b.tip_cents = p_tip_cents then
      return jsonb_build_object('ok', true, 'outcome', 'replayed', 'version', b.version, 'deadline_at', b.deadline_at);
    end if;
    return jsonb_build_object('ok', false, 'code', 'stale', 'version', b.version);
  end if;
  if b.version >= 20 then return jsonb_build_object('ok', false, 'code', 'too_many'); end if;

  -- Another live ticket of this guest blocks (sent, or accepted and not paid);
  -- one past its clock does not (the poll or the cron ends it and tells the guest).
  select id into v_other from public.pay_bills
   where consumer_id = b.consumer_id and livemode = b.livemode and id <> b.id
     and ((status = 'sent' and deadline_at > p_now and ended_by is null and left_by is null)
       or (status = 'accepted' and (deadline_at > p_now or charging_at is not null)))
   limit 1;
  if v_other is not null then
    return jsonb_build_object('ok', false, 'code', 'guest_busy');
  end if;

  q := public.pay_bill_quote(b.consumer_id, b.place_id, b.currency, b.livemode, p_bill_cents, p_tip_cents, p_now);
  update public.pay_bills
     set status = 'sent', version = b.version + 1, bill_cents = p_bill_cents, tip_cents = p_tip_cents,
         quote = q, staff_key_hash = p_key_hash, updated_at = p_now,
         received_version = null, received_at = null, received_key_hash = null,
         expires_at = b.deadline_at
   where id = b.id returning * into b;
  return jsonb_build_object('ok', true, 'outcome', 'sent', 'version', b.version, 'expires_at', b.deadline_at, 'deadline_at', b.deadline_at);
end $$;

drop function if exists internal.waiter_codes_on();

delete from public.app_limit_hits where key = 'waiter_code_wrong_tries_per_checkout';
delete from public.app_limits where key = 'waiter_code_wrong_tries_per_checkout';
