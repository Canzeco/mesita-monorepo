-- MESITA-5949 (Genesis, follow-up of MESITA-5933) — pay_bill_send checks the
-- waiter's code itself.
--
-- Before, only service-bill-send's billCodeRefusal (_shared/bills/pay-bill.ts)
-- asked for the code: a direct service-role call of pay_bill_send sent a bill
-- with no code even while the flag waiter_codes was on. Now the function
-- refuses that send in the same transaction that would stamp the bill, under
-- the guest's bill lock and the bill's row lock:
--
--   waiter_codes on, and the bill holds no code of its own place
--     → { ok: false, code: 'code_needed', code_step: 'needed' | 'no_codes' }
--       and nothing is written. no_codes when the place holds no active code.
--
-- A code is the bill's once waiter_code_check matched it while it was active;
-- the owner disabling it later does not unsend the bill (readBillCode reads
-- that bill as done, the same rule).
--
-- The flag is read by internal.waiter_codes_on(), the rule of
-- _shared/core/flags.ts: on only for the boolean true; a missing row or key
-- is off. A read that fails raises, and the raise aborts the send: the gate
-- fails closed, as billCodeRefusal's 503 code_unchecked does.
--
-- Flag off: the function answers exactly as before. Same signature, so the
-- Edge Function that runs today keeps working while this deploys; the
-- Edge Function's own early refusal stays, so the screen hears code_needed
-- before any lock is taken.
--
-- Safe to run again: create or replace of two functions, no table change.
-- Rollback: re-run pay_bill_send from 20261204130000_bills_one_row.sql and
-- drop internal.waiter_codes_on().

create or replace function internal.waiter_codes_on()
returns boolean
language sql
stable
security definer
set search_path = public
as $function$
  select coalesce(
    (select (c.feature_flags -> 'waiter_codes') = 'true'::jsonb
       from public.app_config c
      where c.id = 1),
    false);
$function$;

comment on function internal.waiter_codes_on() is
  'MESITA-5949: the feature flag waiter_codes as the database reads it, the rule of _shared/core/flags.ts (on only for the boolean true; a missing row or key is off).';

revoke all on function internal.waiter_codes_on() from public, anon, authenticated;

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

  -- MESITA-5949: the waiter's code, read under the row lock. waiter_code_check
  -- takes the same locks, so a code matched a moment ago is seen here.
  if internal.waiter_codes_on()
     and not exists (select 1 from public.place_waiter_codes w
                      where w.id = b.waiter_code_id and w.place_id = b.place_id) then
    return jsonb_build_object('ok', false, 'code', 'code_needed',
      'code_step', case when exists (select 1 from public.place_waiter_codes w
                                      where w.place_id = b.place_id and w.disabled_at is null)
                        then 'needed' else 'no_codes' end);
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
