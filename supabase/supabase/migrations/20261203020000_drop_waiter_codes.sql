-- MESITA-5467 — waiter codes, step 2 of 2 (MESITA-5464 shipped step 1: the
-- Edge Functions stopped using them; the waiter's key is the guest's QR,
-- pay_scan_place). Now the schema follows:
--
--   b. the bill functions stop writing waiter_id / waiter_name /
--      received_waiter_id / wrong_codes; pay_bill_send and pay_bill_receive
--      lose their waiter parameters
--   c. drops: waiter_code_try, place_staff_code_start, the owner trigger that
--      minted a first code, place_waiters, the waiter columns, wrong_codes
--
-- pay_tabs.waiter_name stays one more deploy: main's Edge Functions still
-- select it (tab.ts, list-visits.ts; this PR stops that). The bills merge
-- (MESITA-5452) drops it with pay_tabs. place_charge_tries stays (nothing
-- writes it now). guest_ticket_closed and guest_suspensions stay: Admin ›
-- Security lists the past suspensions.

-- ── b. The bill functions ───────────────────────────────────────────────────

-- Same name, new signature; the Edge Functions call it by named arguments
-- without the waiter ones since #5377.
-- contract-drop-ok: #5377
drop function public.pay_bill_send(uuid, uuid, integer, integer, integer, text, integer, timestamptz, uuid, text);

create function public.pay_bill_send(p_bill_id uuid, p_place_id uuid, p_version integer, p_bill_cents integer, p_tip_cents integer, p_key_hash text, p_window_minutes integer default 15, p_now timestamptz default now())
returns jsonb
language plpgsql
security definer
set search_path = public
as $$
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
  perform public.pay_guest_lock(b.consumer_id);
  select * into b from public.pay_bills where id = p_bill_id for update;
  if b.status = 'accepted' then return jsonb_build_object('ok', false, 'code', 'accepted'); end if;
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

  -- Another live sent ticket of this guest blocks; one past its clock does
  -- not (the poll or the cron ends it and tells the guest).
  select id into v_other from public.pay_bills
   where consumer_id = b.consumer_id and livemode = b.livemode and status = 'sent' and id <> b.id
     and deadline_at > p_now and ended_by is null and left_by is null;
  if v_other is not null
     or exists (select 1 from public.guest_pay_attempts a
                 where a.consumer_id = b.consumer_id and a.livemode = b.livemode
                   and a.status in ('opening', 'due')
                   and (a.expires_at > p_now or a.charging_at is not null)) then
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
end;
$$;

-- Same name, new signature; the Edge Functions call it by named arguments
-- without the waiter ones since #5377.
-- contract-drop-ok: #5377
drop function public.pay_bill_receive(uuid, uuid, integer, text, uuid, timestamptz);

create function public.pay_bill_receive(p_bill_id uuid, p_place_id uuid, p_version integer, p_key_hash text, p_now timestamptz default now())
returns jsonb
language plpgsql
security definer
set search_path = public
as $$
declare
  b public.pay_bills;
  a public.guest_pay_attempts;
  q jsonb;
  r jsonb;
begin
  select * into b from public.pay_bills where id = p_bill_id;
  if not found then return jsonb_build_object('ok', false, 'code', 'gone'); end if;
  if b.place_id is distinct from p_place_id then return jsonb_build_object('ok', false, 'code', 'forbidden'); end if;
  perform public.pay_guest_lock(b.consumer_id);
  perform public.wallet_lock(b.consumer_id, b.place_id);
  select * into b from public.pay_bills where id = p_bill_id for update;

  if b.status = 'accepted' then
    select * into a from public.guest_pay_attempts where id = b.attempt_id for update;
    if a.status = 'closed' then return jsonb_build_object('ok', true, 'outcome', 'paid', 'tab_id', a.tab_id); end if;
    -- A payment already going through finishes (MESITA-5236 E6).
    if a.charging_at is null and (b.ended_by is not null or b.left_by is not null
        or a.status = 'released' or b.deadline_at <= p_now) then
      return jsonb_build_object('ok', false, 'code', 'ended');
    end if;
    if b.version is distinct from p_version then
      return jsonb_build_object('ok', false, 'code', 'stale', 'version', b.version);
    end if;
    r := public.pay_guest_claim_confirm(a.id, b.place_id, p_key_hash, p_now);
    if (r->>'ok')::boolean is not true then return r; end if;
    r := public.pay_guest_close(a.id, p_now);
    if (r->>'ok')::boolean is not true then raise exception 'receive_close:%', r->>'code'; end if;
    return jsonb_build_object('ok', true, 'outcome', 'paid', 'tab_id', r->>'tab_id');
  end if;

  if b.ended_by is not null or b.left_by is not null or b.status in ('cancelled', 'expired')
     or (b.status = 'sent' and b.deadline_at <= p_now) then
    return jsonb_build_object('ok', false, 'code', 'ended');
  end if;
  if b.status <> 'sent' then return jsonb_build_object('ok', false, 'code', b.status); end if;
  if b.version is distinct from p_version then
    return jsonb_build_object('ok', false, 'code', 'stale', 'version', b.version);
  end if;
  if b.received_version is not distinct from b.version then
    return jsonb_build_object('ok', true, 'outcome', 'ready');
  end if;
  q := public.pay_bill_quote(b.consumer_id, b.place_id, b.currency, b.livemode, b.bill_cents, b.tip_cents, p_now);
  if q is distinct from b.quote then
    update public.pay_bills set quote = q, version = b.version + 1, updated_at = p_now,
           received_version = null, received_at = null, received_key_hash = null
     where id = b.id;
    return jsonb_build_object('ok', false, 'code', 'stale', 'version', b.version + 1);
  end if;
  update public.pay_bills
     set received_version = b.version, received_at = p_now, received_key_hash = p_key_hash,
         took_cents = (q->>'outside_cents')::integer, updated_at = p_now
   where id = b.id;
  return jsonb_build_object('ok', true, 'outcome', 'ready');
end;
$$;

revoke all on function public.pay_bill_send(uuid, uuid, integer, integer, integer, text, integer, timestamptz) from public, anon, authenticated;
grant execute on function public.pay_bill_send(uuid, uuid, integer, integer, integer, text, integer, timestamptz) to service_role;
revoke all on function public.pay_bill_receive(uuid, uuid, integer, text, timestamptz) from public, anon, authenticated;
grant execute on function public.pay_bill_receive(uuid, uuid, integer, text, timestamptz) to service_role;

create or replace function public.pay_guest_insert_closed(p_attempt public.guest_pay_attempts, p_now timestamptz)
returns uuid
language plpgsql
security definer
set search_path = public
as $$
declare
  v_id uuid;
  v_key constant text := 'cc873e0cc5c6d9a278d6804d17e2b06e46cd1e68701b86cbe7a87675f6121775';
begin
  -- MESITA-5456: origin is left to its default ('guest'). MESITA-5464: no waiter.
  insert into public.pay_tabs (
    place_id, consumer_id, token_hash, status, currency, livemode,
    bill_cents, tip_cents, bill_version, billed_at, pay_request_id,
    credit_cents, cash_bill_cents, cash_tip_cents, card_bill_cents, card_tip_cents,
    cash_received_cents, paying_at, paid_at, verified_at, verified_key_hash,
    expires_at, cashback_line, cashback_bps)
  values (
    p_attempt.place_id, p_attempt.consumer_id, p_attempt.token_hash, 'paid',
    p_attempt.currency, p_attempt.livemode, p_attempt.bill_cents, p_attempt.tip_cents,
    1, p_now, p_attempt.request_id, p_attempt.credit_cents,
    case when p_attempt.tender = 'cash' then p_attempt.cash_cents - p_attempt.tip_cents else 0 end,
    case when p_attempt.tender = 'cash' then p_attempt.tip_cents else 0 end,
    case when p_attempt.tender = 'card' then p_attempt.card_cents - p_attempt.tip_cents else 0 end,
    case when p_attempt.tender = 'card' then p_attempt.tip_cents else 0 end,
    case when p_attempt.tender = 'cash' then p_attempt.cash_cents else null end,
    p_now, p_now, p_now, v_key, p_attempt.expires_at,
    p_attempt.cashback_line, p_attempt.cashback_bps)
  returning id into v_id;
  if p_attempt.payment_id is not null then
    update public.wallet_payments set tab_id = v_id, updated_at = now() where id = p_attempt.payment_id;
  end if;
  update public.guest_pay_attempts
     set status = 'closed', tab_id = v_id
   where id = p_attempt.id;
  return v_id;
end;
$$;

-- Same name, new signature; the Edge Functions call it by named arguments
-- without the waiter ones since #5377.
-- contract-drop-ok: #5377
drop function public.place_visit_rows(uuid, boolean);

create function public.place_visit_rows(p_place_id uuid, p_livemode boolean)
returns table(id uuid, consumer_id uuid, at timestamptz, status text, bill_cents integer, tip_cents integer, credit_cents integer, cash_bill_cents integer, cash_tip_cents integer, card_bill_cents integer, card_tip_cents integer, ticket text, refunded_cents bigint)
language sql
stable
security definer
set search_path = public
as $$
  -- A Visit is a paid bill the waiter signed (MESITA-5456: every tab is a
  -- guest's; none is split).
  select t.id, t.consumer_id, coalesce(t.paid_at, t.created_at),
         t.status, t.bill_cents, t.tip_cents,
         coalesce(t.credit_cents, 0), coalesce(t.cash_bill_cents, 0), coalesce(t.cash_tip_cents, 0),
         coalesce(t.card_bill_cents, 0), coalesce(t.card_tip_cents, 0),
         t.ticket,
         (select coalesce(sum(p.refunded_cents + p.credit_refunded_cents), 0)::bigint
            from public.wallet_payments p where p.tab_id = t.id and p.paid_at is not null)
    from public.pay_tabs t
   where t.place_id = p_place_id and t.livemode = p_livemode
     and t.status = 'paid' and t.verified_at is not null
$$;

revoke all on function public.place_visit_rows(uuid, boolean) from public, anon, authenticated;
grant execute on function public.place_visit_rows(uuid, boolean) to service_role;

-- The rest only clear received_waiter_id, check a removed waiter, or show a
-- name: edit the live bodies in place, so nothing else in them moves.
do $$
declare
  f text;
  d text;
begin
  foreach f in array array['pay_bill_accept', 'pay_bill_decline', 'pay_bill_end', 'pay_bill_requote', 'pay_bill_unreceive', 'place_monitor_list', 'pay_guest_code_set'] loop
    d := pg_get_functiondef(format('public.%I', f)::regproc);
    d := replace(d, ', received_waiter_id = null', '');
    d := regexp_replace(d,
      E'\\n\\s*and \\(b\\.received_waiter_id is null or exists \\(\\n\\s*select 1 from public\\.place_waiters w where w\\.id = b\\.received_waiter_id and w\\.removed_at is null\\)\\)', '');
    d := regexp_replace(d, E'\\n\\s*''waiter_name'', (t|pb)\\.waiter_name,', '', 'g');
    d := replace(d, 'wrong_codes = case when pay_guest_codes.expires_at > p_now then pay_guest_codes.wrong_codes else 0 end, ', '');
    execute d;
  end loop;
end;
$$;

-- ── c. Drops ────────────────────────────────────────────────────────────────

drop trigger if exists place_owner_staff_code on public.place_managers;
drop function if exists public.place_owner_staff_code();
drop function if exists public.place_staff_code_start(uuid);
drop function if exists public.waiter_code_try(text, uuid, text, text, timestamptz);

alter table public.pay_bills
  drop column waiter_id,
  drop column received_waiter_id,
  drop column waiter_name,
  drop column wrong_codes;
alter table public.pay_tabs drop column waiter_id;
alter table public.pay_guest_codes drop column wrong_codes;

drop table public.place_waiters;

-- Nothing left may name what went.
do $$
declare
  v text;
begin
  select string_agg(p.proname, ', ') into v
    from pg_proc p join pg_namespace n on n.oid = p.pronamespace
   where n.nspname = 'public'
     and (p.prosrc ~ 'place_waiters|waiter_code_try|received_waiter_id|wrong_codes'
          or p.prosrc ~ '\mwaiter_(id|name)\M');
  if v is not null then raise exception 'waiter code refs left in: %', v; end if;
end;
$$;
