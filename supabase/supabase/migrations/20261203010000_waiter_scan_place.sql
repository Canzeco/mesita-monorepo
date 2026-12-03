-- MESITA-5464 — waiter codes are gone (Pato, 2026-12-02: "fuck the waiter
-- codes"). The waiter scans the guest's live QR and goes straight to the
-- bill: the QR (or a bill it opened) is the waiter's only key, and the
-- guest's own Pay is the check on every bill.
--
-- Step 1 of 2 (contract-drops): add what the Edge Functions now call.
--   a. pay_scan_place   the place of a live QR or a recent bill (replaces
--                       waiter_code_try, minus the code)
--   b. pay_bill_receive's p_waiter_id defaults to null, so callers stop
--      passing it
-- Step 2 (MESITA-5465) drops place_waiters, waiter_code_try, the waiter
-- columns and parameters once this deploy is live.

-- ── a. The scan ─────────────────────────────────────────────────────────────

create or replace function public.pay_scan_place(p_token_hash text, p_bill_id uuid, p_now timestamptz default now())
returns jsonb
language plpgsql
stable
security definer
set search_path = public
as $$
declare
  v_consumer uuid;
  v_at uuid;
begin
  if p_token_hash is not null then
    select consumer_id, place_id into v_consumer, v_at from public.pay_guest_codes
     where ((token_hash = p_token_hash and expires_at > p_now)
        or (prev_token_hash = p_token_hash and prev_until > p_now))
       and closed_at is null;
  else
    select consumer_id, place_id into v_consumer, v_at from public.pay_bills
     where id = p_bill_id and created_at > p_now - interval '3 hours';
  end if;
  if v_consumer is null then
    return jsonb_build_object('ok', false, 'code', 'code_gone');
  end if;
  if v_at is null then
    return jsonb_build_object('ok', false, 'code', 'place_needed');
  end if;
  if not exists (select 1 from public.places where id = v_at and state = 'active') then
    return jsonb_build_object('ok', false, 'code', 'gone');
  end if;
  return jsonb_build_object('ok', true, 'place_id', v_at);
end;
$$;

revoke all on function public.pay_scan_place(text, uuid, timestamptz) from public, anon, authenticated;
grant execute on function public.pay_scan_place(text, uuid, timestamptz) to service_role;

-- ── b. pay_bill_receive without a waiter ────────────────────────────────────

do $$
declare
  d text := pg_get_functiondef('public.pay_bill_receive(uuid, uuid, integer, text, uuid, timestamptz)'::regprocedure);
begin
  d := replace(d, 'p_waiter_id uuid,', 'p_waiter_id uuid DEFAULT NULL::uuid,');
  if d !~ 'p_waiter_id uuid DEFAULT NULL::uuid' then raise exception 'pay_bill_receive: signature moved'; end if;
  execute d;
end;
$$;
