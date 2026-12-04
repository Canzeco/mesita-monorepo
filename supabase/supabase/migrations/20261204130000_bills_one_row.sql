-- MESITA-5452 6b (MESITA-5506): one bill row from open to paid or ended.
--
-- pay_bills absorbs what guest_pay_attempts and pay_tabs copied out of it:
-- the payment (tender, credit/cash/card, held/charging/paid/needs_review/
-- ending, end_reason, the frozen cashback line and rate), the guest's keys
-- and label, and the ticket. A visit is status = 'paid'.
--
--   open ─send─▶ sent ─Pay─▶ accepted ─Receive─▶ paid
--    │  ◀─fix──  │ ⇅ declined     │
--    └───────────┴───────────────┴──▶ cancelled · expired  (ended_by / left_by / end_reason)
--
-- An accepted bill holds the guest's credit through its wallet_payments row
-- (bill_id). pay_bill_pay is the one transition that pays: the row is paid,
-- the credit spent, the cashback granted (the pay_tabs_grant_cashback and
-- pay_tabs_follow_parts triggers folded in). pay_bill_end ends an accepted
-- bill in one transaction: the row fails, the hold is free. No card pays a
-- bill (MESITA-4708): the card-hold steps are not ported.
--
-- Expand half: guest_pay_attempts, pay_tabs, the pay_guest_*/pay_tab_*
-- functions, pay_bills.attempt_id and the tab_id columns stay for the deploy
-- window and go in the next PR (contract-drops). pay_guest_codes becomes
-- pay_codes; a view keeps the old name for the window. The old QR functions
-- answer through the new ones.

do $lock$ begin
  perform set_config('lock_timeout', '20s', true);
  lock table public.pay_bills, public.guest_pay_attempts, public.pay_tabs, public.pay_guest_codes,
             public.wallet_payments, public.wallet_entries in share row exclusive mode;
end $lock$;

-- ── pay_bills: the payment columns ─────────────────────────────────────────

alter table public.pay_bills
  add column ticket text check (ticket is null or char_length(ticket) <= 64),
  add column end_reason text check (end_reason is null or end_reason = any (array['declined', 'rejected', 'expired', 'cancelled'])),
  add column tender text check (tender is null or tender = any (array['credits', 'card', 'cash'])),
  add column credit_cents integer check (credit_cents is null or credit_cents >= 0),
  add column cash_cents integer check (cash_cents is null or cash_cents >= 0),
  add column card_cents integer check (card_cents is null or card_cents >= 0),
  add column held_at timestamptz,
  add column charging_at timestamptz,
  add column paid_at timestamptz,
  add column needs_review_at timestamptz,
  add column ending_at timestamptz,
  add column cashback_line text,
  add column cashback_bps integer check (cashback_bps is null or (cashback_bps >= 0 and cashback_bps <= 10000)),
  add column token_hash text check (token_hash is null or token_hash ~ '^[0-9a-f]{64}$'),
  add column prev_token_hash text check (prev_token_hash is null or prev_token_hash ~ '^[0-9a-f]{64}$'),
  add column prev_token_until timestamptz,
  add column confirmed_key_hash text check (confirmed_key_hash is null or confirmed_key_hash ~ '^[0-9a-f]{64}$'),
  add column guest_label text;

alter table public.pay_bills drop constraint pay_bills_check;
alter table public.pay_bills drop constraint pay_bills_status_check;
alter table public.pay_bills add constraint pay_bills_status_check
  check (status = any (array['open', 'sent', 'accepted', 'declined', 'paid', 'cancelled', 'expired']));
alter table public.pay_bills drop constraint pay_bills_check1;
alter table public.pay_bills add constraint pay_bills_billed_check
  check (status <> all (array['sent', 'accepted', 'paid']) or (bill_cents is not null and quote is not null));

create index pay_bills_paid_place_idx on public.pay_bills (place_id, paid_at desc) where status = 'paid';

-- ── wallet_payments, wallet_entries: bill_id ───────────────────────────────

alter table public.wallet_payments add column bill_id uuid references public.pay_bills (id) on delete restrict;
create index wallet_payments_bill_idx on public.wallet_payments (bill_id) where bill_id is not null;
alter table public.wallet_entries add column bill_id uuid references public.pay_bills (id) on delete restrict;
create unique index wallet_entries_bill_cashback_once_idx on public.wallet_entries (bill_id) where kind = 'cashback';
-- A bill's cashback names its bill (a tab's named its tab until the next PR).
alter table public.wallet_entries drop constraint wallet_entries_kind_shape_chk;
alter table public.wallet_entries add constraint wallet_entries_kind_shape_chk check (
  case kind
    when 'prepay' then amount_cents > 0 and purchase_id is not null and payment_id is null and gift_id is null
    when 'voucher' then amount_cents > 0 and purchase_id is not null and payment_id is null and gift_id is null
    when 'bonus' then amount_cents > 0 and purchase_id is not null and payment_id is null and gift_id is null
    when 'cashback' then amount_cents > 0 and (tab_id is not null or bill_id is not null)
      and purchase_id is null and payment_id is null and gift_id is null
    when 'story' then amount_cents > 0 and tab_id is null and bill_id is null and purchase_id is null and payment_id is null and gift_id is null
    when 'spend' then amount_cents < 0 and payment_id is not null and purchase_id is null and gift_id is null
    when 'reversal' then amount_cents < 0 and (purchase_id is not null or payment_id is not null) and gift_id is null
    when 'refund' then amount_cents > 0 and payment_id is not null and purchase_id is null and gift_id is null
    when 'gift_out' then amount_cents < 0 and gift_id is not null and purchase_id is null and payment_id is null
    when 'gift_in' then amount_cents > 0 and gift_id is not null and purchase_id is null and payment_id is null
    when 'gift_back' then amount_cents > 0 and gift_id is not null and purchase_id is null and payment_id is null
    else false
  end);

-- ── pay_codes (was pay_guest_codes) ────────────────────────────────────────

-- contract-drop-ok: unused the name stays: pay_guest_codes is recreated below as a pass-through view with every column
alter table public.pay_guest_codes rename to pay_codes;
-- The deploy window: the Edge Functions built before this PR read the old name.
create view public.pay_guest_codes with (security_invoker = true) as select * from public.pay_codes;
revoke all on public.pay_guest_codes from anon, authenticated;
grant select on public.pay_guest_codes to service_role;

-- ── The bills accepted so far, folded from their attempt and ticket ────────

update public.pay_bills b
   set tender = a.tender, credit_cents = a.credit_cents, cash_cents = a.cash_cents, card_cents = a.card_cents,
       held_at = a.held_at, charging_at = a.charging_at, needs_review_at = a.needs_review_at, ending_at = a.ending_at,
       cashback_line = a.cashback_line, cashback_bps = a.cashback_bps,
       token_hash = a.token_hash, prev_token_hash = a.prev_token_hash, prev_token_until = a.prev_token_until,
       confirmed_key_hash = a.confirmed_key_hash, guest_label = a.guest_label, ticket = t.ticket,
       end_reason = case when a.status = 'released' then a.end_reason end,
       paid_at = case when a.status = 'closed' then coalesce(t.paid_at, a.charging_at, b.updated_at) end,
       status = case a.status
                  when 'closed' then 'paid'
                  when 'released' then case when a.end_reason = 'expired' then 'expired' else 'cancelled' end
                  else b.status end
  from public.guest_pay_attempts a
  left join public.pay_tabs t on t.id = a.tab_id
 where a.id = b.attempt_id and b.tender is null;

update public.wallet_payments w
   set bill_id = b.id
  from public.guest_pay_attempts a
  join public.pay_bills b on b.attempt_id = a.id
 where w.bill_id is null and (w.id = a.payment_id or (a.tab_id is not null and w.tab_id = a.tab_id));

alter table public.pay_bills add constraint pay_bills_paid_check check ((status = 'paid') = (paid_at is not null));

-- ── The QR code ─────────────────────────────────────────────────────────────

create function public.pay_bill_lock(p_consumer_id uuid)
returns void language sql set search_path = public as $$
  -- The same key as pay_guest_lock: old and new functions serialize together.
  select pg_advisory_xact_lock(hashtextextended('pay-guest:' || p_consumer_id::text, 0));
$$;

create function public.pay_code_set(
  p_consumer_id uuid, p_token_hash text, p_short_hash text default null, p_ttl interval default '00:10:00'::interval,
  p_now timestamptz default now(), p_place_id uuid default null)
returns jsonb language plpgsql security definer set search_path = public as $$
begin
  perform public.pay_bill_lock(p_consumer_id);
  insert into public.pay_codes (consumer_id, token_hash, expires_at, updated_at, place_id)
  values (p_consumer_id, p_token_hash, p_now + p_ttl, p_now, (select id from public.places where id = p_place_id))
  on conflict (consumer_id) do update
    set prev_token_hash = case when pay_codes.expires_at > p_now then pay_codes.token_hash end,
        prev_until = case when pay_codes.expires_at > p_now then p_now + interval '5 minutes' end,
        token_hash = excluded.token_hash,
        place_id = coalesce(excluded.place_id, case when pay_codes.expires_at > p_now then pay_codes.place_id end),
        -- A new QR is a new ticket only once the old one ended.
        closed_at = null,
        expires_at = excluded.expires_at, updated_at = p_now;
  return jsonb_build_object('ok', true, 'expires_at', p_now + p_ttl);
end $$;

create function public.pay_code_draft(
  p_token_hash text, p_bill_cents integer, p_tip_cents integer, p_step text, p_now timestamptz default now())
returns jsonb language plpgsql security definer set search_path = public as $$
declare
  v_scanned timestamptz;
begin
  update public.pay_codes
     set scanned_at = case when draft_at is null or draft_at < p_now - interval '15 seconds' or scanned_at is null
                           then p_now else scanned_at end,
         draft_bill_cents = p_bill_cents, draft_tip_cents = p_tip_cents, draft_step = p_step, draft_at = p_now
   where (token_hash = p_token_hash and expires_at > p_now)
      or (prev_token_hash = p_token_hash and prev_until > p_now)
  returning scanned_at into v_scanned;
  if not found then return jsonb_build_object('ok', false, 'code', 'code_gone'); end if;
  return jsonb_build_object('ok', true, 'deadline_at', v_scanned + interval '10 minutes');
end $$;

create function public.pay_code_place(p_token_hash text, p_bill_id uuid, p_now timestamptz default now())
returns jsonb language plpgsql stable security definer set search_path = public as $$
declare
  v_consumer uuid;
  v_at uuid;
begin
  if p_token_hash is not null then
    select consumer_id, place_id into v_consumer, v_at from public.pay_codes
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
  if not exists (select 1 from public.places where id = v_at and status = 'active') then
    return jsonb_build_object('ok', false, 'code', 'gone');
  end if;
  return jsonb_build_object('ok', true, 'place_id', v_at);
end $$;

-- The deploy window: the old names answer through the new functions.
create or replace function public.pay_guest_code_set(
  p_consumer_id uuid, p_token_hash text, p_short_hash text default null, p_ttl interval default '00:10:00'::interval,
  p_now timestamptz default now(), p_place_id uuid default null)
returns jsonb language sql security definer set search_path = public as $$
  select public.pay_code_set(p_consumer_id, p_token_hash, p_short_hash, p_ttl, p_now, p_place_id);
$$;
create or replace function public.pay_guest_draft_set(
  p_token_hash text, p_bill_cents integer, p_tip_cents integer, p_step text, p_now timestamptz default now())
returns jsonb language sql security definer set search_path = public as $$
  select public.pay_code_draft(p_token_hash, p_bill_cents, p_tip_cents, p_step, p_now);
$$;
create or replace function public.pay_scan_place(p_token_hash text, p_bill_id uuid, p_now timestamptz default now())
returns jsonb language sql stable security definer set search_path = public as $$
  select public.pay_code_place(p_token_hash, p_bill_id, p_now);
$$;

-- ── The waiter opens and sends ──────────────────────────────────────────────

create or replace function public.pay_bill_open(
  p_code_hash text, p_again_bill_id uuid, p_place_id uuid, p_currency text, p_livemode boolean, p_key_hash text,
  p_now timestamptz default now())
returns jsonb language plpgsql security definer set search_path = public as $$
declare
  v_consumer uuid;
  b public.pay_bills;
  v_scanned timestamptz;
  v_deadline timestamptz;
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
end $$;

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

create or replace function public.pay_bill_requote(p_consumer_id uuid, p_place_id uuid, p_now timestamptz default now())
returns integer language plpgsql security definer set search_path = public as $$
declare
  b public.pay_bills;
  q jsonb;
  n integer := 0;
begin
  if not exists (
    select 1 from public.pay_bills
     where consumer_id = p_consumer_id and place_id = p_place_id and status = 'sent') then
    return 0;
  end if;
  perform public.pay_bill_lock(p_consumer_id);
  perform public.wallet_lock(p_consumer_id, p_place_id);
  for b in
    select * from public.pay_bills
     where consumer_id = p_consumer_id and place_id = p_place_id and status = 'sent'
       and ended_by is null and left_by is null and not not_mine and deadline_at > p_now
     for update
  loop
    q := public.pay_bill_quote(b.consumer_id, b.place_id, b.currency, b.livemode, b.bill_cents, b.tip_cents, p_now);
    if q is distinct from b.quote then
      update public.pay_bills set quote = q, version = b.version + 1, updated_at = p_now,
             received_version = null, received_at = null, received_key_hash = null
       where id = b.id;
      n := n + 1;
    end if;
  end loop;
  return n;
end $$;

-- ── The transition that pays ────────────────────────────────────────────────

-- An accepted bill becomes paid: its payment row is paid and the credit it
-- held is spent; the part not paid with credit earns the bill's frozen
-- cashback (never the tip; the ceiling of one bill, MESITA-4831; available an
-- hour later). The cashback never stops a bill from being paid. Callers check
-- who may pay it (the waiter's Receive, the guest's Pay after it, the owner's
-- cash received); this one only refuses what cannot be paid.
create function public.pay_bill_pay(p_bill_id uuid, p_now timestamptz default now())
returns jsonb language plpgsql security definer set search_path = public as $$
declare
  b public.pay_bills;
  w public.wallet_payments;
  v_earn integer;
  v_line text;
  v_bps integer;
  r record;
  v_amount integer;
begin
  select * into b from public.pay_bills where id = p_bill_id;
  if not found then return jsonb_build_object('ok', false, 'code', 'not_found'); end if;
  perform public.wallet_lock(b.consumer_id, b.place_id);
  select * into b from public.pay_bills where id = p_bill_id for update;
  if b.status = 'paid' then
    return jsonb_build_object('ok', true, 'outcome', 'already', 'attempt_id', b.id, 'tab_id', b.id, 'status', 'paid');
  end if;
  if b.status <> 'accepted' or b.tender is null then
    return jsonb_build_object('ok', false, 'code', 'released', 'end_reason', b.end_reason);
  end if;
  if b.tender = 'card' then
    return jsonb_build_object('ok', false, 'code', 'card_pending');
  end if;

  select * into w from public.wallet_payments
   where bill_id = b.id order by created_at desc limit 1 for update;
  if found and w.paid_at is null then
    if w.status not in ('opening', 'open') then
      return jsonb_build_object('ok', false, 'code', 'released');
    end if;
    update public.wallet_payments set status = 'paid', paid_at = p_now, updated_at = now() where id = w.id;
    if w.credit_cents > 0 then
      insert into public.wallet_entries (consumer_id, place_id, kind, amount_cents, currency, payment_id, livemode, available_at)
      values (w.consumer_id, w.place_id, 'spend', -w.credit_cents, w.currency, w.id, w.livemode, p_now);
    end if;
  end if;

  update public.pay_bills
     set status = 'paid', paid_at = p_now, charging_at = coalesce(charging_at, p_now), updated_at = p_now
   where id = b.id;

  -- The cashback (was the pay_tabs_grant_cashback trigger).
  begin
    v_earn := case b.tender when 'cash' then coalesce(b.cash_cents, 0) - b.tip_cents else 0 end;
    if v_earn > 0 and b.consumer_id is not null
       and (b.cashback_bps is not null
            or exists (select 1 from public.place_settings s where s.place_id = b.place_id and s.loyalty_cards))
       and not exists (select 1 from public.wallet_entries e where e.bill_id = b.id and e.kind = 'cashback') then
      v_line := case when b.cashback_bps is not null then coalesce(b.cashback_line, 'returning') else 'returning' end;
      select * into r from public.place_cashback_rates(b.place_id);
      v_bps := coalesce(b.cashback_bps, case v_line when 'returning' then r.returning_bps else 0 end);
      v_amount := least((v_earn::bigint * coalesce(v_bps, 0) / 10000)::integer, public.visit_cashback_cap_cents());
      if v_amount > 0 then
        insert into public.wallet_entries (consumer_id, place_id, kind, amount_cents, currency, bill_id, livemode, available_at, reason)
        values (b.consumer_id, b.place_id, 'cashback', v_amount, lower(b.currency), b.id, b.livemode,
                p_now + interval '1 hour', v_line);
      end if;
    end if;
  exception when others then
    raise warning 'pay_bill_pay cashback (%): %', b.id, sqlerrm;
  end;

  raise log '[pay-bill] %', jsonb_build_object('bill_id', b.id, 'from', 'accepted', 'to', 'paid', 'tender', b.tender);
  return jsonb_build_object('ok', true, 'outcome', 'closed', 'attempt_id', b.id, 'tab_id', b.id, 'status', 'paid');
end $$;

-- ── The guest answers ───────────────────────────────────────────────────────

create or replace function public.pay_bill_accept(
  p_bill_id uuid, p_consumer_id uuid, p_version integer, p_token_hash text,
  p_window_minutes integer default 60, p_now timestamptz default now())
returns jsonb language plpgsql security definer set search_path = public as $$
declare
  b public.pay_bills;
  q jsonb;
  r jsonb;
  v_ready boolean;
  v_credit integer;
  v_cash integer;
  v_tender text;
  v_label text;
  v_other uuid;
begin
  if p_token_hash is null or p_token_hash !~ '^[0-9a-f]{64}$' then
    return jsonb_build_object('ok', false, 'code', 'bad_request');
  end if;
  select * into b from public.pay_bills where id = p_bill_id and consumer_id = p_consumer_id;
  if not found then return jsonb_build_object('ok', false, 'code', 'gone'); end if;
  perform public.pay_bill_lock(p_consumer_id);
  perform public.wallet_lock(p_consumer_id, b.place_id);
  select * into b from public.pay_bills where id = p_bill_id for update;

  if b.status = 'paid' then
    return jsonb_build_object('ok', true, 'outcome', 'replayed', 'attempt_id', b.id, 'status', 'closed', 'tab_id', b.id);
  end if;
  if b.status = 'accepted' then
    return jsonb_build_object('ok', true, 'outcome', 'replayed', 'attempt_id', b.id,
      'status', case when b.tender = 'cash' then 'due' else 'opening' end, 'tab_id', null);
  end if;
  if b.tender is not null then
    return jsonb_build_object('ok', false, 'code', 'already_final', 'end_reason', b.end_reason);
  end if;
  if b.ended_by is not null or b.left_by is not null or b.not_mine then
    return jsonb_build_object('ok', false, 'code', 'ended');
  end if;
  if b.status <> 'sent' then return jsonb_build_object('ok', false, 'code', b.status); end if;
  if b.deadline_at <= p_now then return jsonb_build_object('ok', false, 'code', 'ended'); end if;
  if b.version is distinct from p_version then
    return jsonb_build_object('ok', false, 'code', 'quote_changed', 'version', b.version);
  end if;

  q := public.pay_bill_quote(b.consumer_id, b.place_id, b.currency, b.livemode, b.bill_cents, b.tip_cents, p_now);
  if q is distinct from b.quote then
    update public.pay_bills set quote = q, version = b.version + 1, updated_at = p_now,
           received_version = null, received_at = null, received_key_hash = null
     where id = b.id;
    return jsonb_build_object('ok', false, 'code', 'quote_changed', 'version', b.version + 1);
  end if;

  -- One live ticket per guest: one past its clock and not being paid ends
  -- here (the timer); any other refuses.
  for v_other in
    select id from public.pay_bills
     where consumer_id = b.consumer_id and livemode = b.livemode and status = 'accepted' and id <> b.id
  loop
    if exists (select 1 from public.pay_bills x where x.id = v_other and x.deadline_at <= p_now and x.charging_at is null) then
      perform public.pay_bill_end(v_other, 'timer', null, null, p_now);
    end if;
  end loop;
  if exists (select 1 from public.pay_bills
              where consumer_id = b.consumer_id and livemode = b.livemode and status = 'accepted' and id <> b.id) then
    return jsonb_build_object('ok', false, 'code', 'too_many_open');
  end if;

  v_ready := b.received_version is not distinct from b.version;
  v_credit := (q->>'credit_cents')::integer;
  v_cash := (q->>'outside_bill_cents')::integer + b.tip_cents;
  v_tender := case when v_cash > 0 then 'cash' else 'credits' end;
  select coalesce(left(coalesce(nullif(trim(c.first_name), ''), 'Guest'), 40), 'Guest') into v_label
    from public.consumers c where c.id = b.consumer_id;

  -- The payment row holds the credit (wallet_balance) until the bill is paid
  -- or ended. It expires no sooner than the ticket's clock.
  if v_tender = 'cash' then
    insert into public.wallet_payments (
      consumer_id, place_id, amount_cents, credit_cents, card_cents, outside_cents, tip_cents,
      currency, status, request_id, livemode, expires_at, part, bill_id)
    values (
      b.consumer_id, b.place_id, b.bill_cents, v_credit, 0, b.bill_cents - v_credit, b.tip_cents,
      b.currency, 'open', b.id, b.livemode, greatest(b.deadline_at, p_now + interval '5 minutes'), 'outside', b.id);
  elsif v_credit > 0 then
    insert into public.wallet_payments (
      consumer_id, place_id, amount_cents, credit_cents, card_cents, outside_cents, tip_cents,
      currency, status, request_id, livemode, expires_at, part, bill_id)
    values (
      b.consumer_id, b.place_id, v_credit, v_credit, 0, 0, 0,
      b.currency, 'open', b.id, b.livemode, greatest(b.deadline_at, p_now + interval '5 minutes'), 'credit', b.id);
  end if;

  update public.pay_bills
     set status = 'accepted', tender = v_tender, credit_cents = v_credit,
         cash_cents = case when v_tender = 'cash' then v_cash else 0 end, card_cents = 0,
         held_at = p_now, token_hash = p_token_hash, guest_label = coalesce(v_label, 'Guest'),
         cashback_line = q->>'line', cashback_bps = (q->>'cashback_bps')::integer,
         charging_at = case when v_ready then p_now end,
         confirmed_key_hash = case when v_ready then b.received_key_hash end,
         updated_at = p_now, received_version = null, received_at = null, received_key_hash = null
   where id = b.id;
  raise log '[pay-bill] %', jsonb_build_object('bill_id', b.id, 'from', 'sent', 'to', 'accepted', 'tender', v_tender);

  -- The waiter already took it: the guest's Pay is the second half.
  if v_ready then
    r := public.pay_bill_pay(b.id, p_now);
    if (r->>'ok')::boolean is not true then raise exception 'accept_pay:%', r->>'code'; end if;
    return jsonb_build_object('ok', true, 'outcome', 'accepted', 'attempt_id', b.id, 'status', 'closed', 'tab_id', b.id);
  end if;
  return jsonb_build_object('ok', true, 'outcome', 'accepted', 'attempt_id', b.id,
    'status', case when v_tender = 'cash' then 'due' else 'opening' end, 'tab_id', null);
end $$;

create or replace function public.pay_bill_decline(
  p_bill_id uuid, p_consumer_id uuid, p_version integer, p_not_mine boolean default false, p_now timestamptz default now())
returns jsonb language plpgsql security definer set search_path = public as $$
declare
  b public.pay_bills;
begin
  perform public.pay_bill_lock(p_consumer_id);
  select * into b from public.pay_bills where id = p_bill_id and consumer_id = p_consumer_id for update;
  if not found then return jsonb_build_object('ok', false, 'code', 'gone'); end if;
  if b.status in ('accepted', 'paid') then return jsonb_build_object('ok', false, 'code', 'accepted'); end if;
  if b.ended_by is not null or b.left_by is not null or b.status in ('cancelled', 'expired') then
    return jsonb_build_object('ok', true, 'outcome', 'already');
  end if;
  if b.deadline_at <= p_now and not p_not_mine then return jsonb_build_object('ok', false, 'code', 'ended'); end if;
  if b.status = 'declined' and not p_not_mine then return jsonb_build_object('ok', true, 'outcome', 'already'); end if;
  if b.status = 'sent' and b.version is distinct from p_version and not p_not_mine then
    return jsonb_build_object('ok', false, 'code', 'quote_changed', 'version', b.version);
  end if;
  update public.pay_bills
     set status = case when p_not_mine then 'cancelled' else 'declined' end, not_mine = p_not_mine,
         ended_by = case when p_not_mine then 'guest' else null end, updated_at = p_now,
         received_version = null, received_at = null, received_key_hash = null
   where id = b.id;
  -- Not my bill: the QR that phone scanned is dead.
  if p_not_mine then
    delete from public.pay_codes where consumer_id = p_consumer_id;
    update public.pay_bills set status = 'cancelled', not_mine = true, ended_by = 'guest', updated_at = p_now
     where consumer_id = p_consumer_id and place_id = b.place_id and status in ('open', 'declined')
       and ended_by is null and left_by is null;
  end if;
  return jsonb_build_object('ok', true, 'outcome', 'declined');
end $$;

-- A guest's new key for an accepted bill (its screen lost the old one).
create function public.pay_bill_reissue_token(
  p_bill_id uuid, p_consumer_id uuid, p_token_hash text, p_now timestamptz default now())
returns jsonb language plpgsql security definer set search_path = public as $$
declare
  b public.pay_bills;
begin
  if p_token_hash is null or p_token_hash !~ '^[0-9a-f]{64}$' then
    return jsonb_build_object('ok', false, 'code', 'bad_request');
  end if;
  select * into b from public.pay_bills where id = p_bill_id for update;
  if not found or b.consumer_id is distinct from p_consumer_id then
    return jsonb_build_object('ok', false, 'code', 'gone');
  end if;
  if b.status = 'paid' then return jsonb_build_object('ok', false, 'code', 'verified'); end if;
  if b.status <> 'accepted' or b.deadline_at <= p_now then
    return jsonb_build_object('ok', false, 'code', 'closed');
  end if;
  if b.prev_token_until is not null and b.prev_token_until > p_now + interval '30 seconds' then
    return jsonb_build_object('ok', false, 'code', 'too_soon');
  end if;
  update public.pay_bills
     set prev_token_hash = token_hash, prev_token_until = p_now + interval '60 seconds', token_hash = p_token_hash
   where id = b.id;
  return jsonb_build_object('ok', true, 'outcome', 'reissued');
end $$;

-- ── The waiter's half ───────────────────────────────────────────────────────

create or replace function public.pay_bill_receive(
  p_bill_id uuid, p_place_id uuid, p_version integer, p_key_hash text, p_now timestamptz default now())
returns jsonb language plpgsql security definer set search_path = public as $$
declare
  b public.pay_bills;
  q jsonb;
  r jsonb;
begin
  select * into b from public.pay_bills where id = p_bill_id;
  if not found then return jsonb_build_object('ok', false, 'code', 'gone'); end if;
  if b.place_id is distinct from p_place_id then return jsonb_build_object('ok', false, 'code', 'forbidden'); end if;
  perform public.pay_bill_lock(b.consumer_id);
  perform public.wallet_lock(b.consumer_id, b.place_id);
  select * into b from public.pay_bills where id = p_bill_id for update;

  if b.status = 'paid' then return jsonb_build_object('ok', true, 'outcome', 'paid', 'tab_id', b.id); end if;
  if b.status = 'accepted' then
    -- A payment already going through finishes (MESITA-5236 E6).
    if b.charging_at is null and (b.ended_by is not null or b.left_by is not null or b.deadline_at <= p_now) then
      return jsonb_build_object('ok', false, 'code', 'ended');
    end if;
    if b.version is distinct from p_version then
      return jsonb_build_object('ok', false, 'code', 'stale', 'version', b.version);
    end if;
    if b.ending_at is not null then
      return jsonb_build_object('ok', false, 'code', 'already_final', 'end_reason', b.end_reason);
    end if;
    update public.pay_bills
       set charging_at = coalesce(charging_at, p_now), confirmed_key_hash = coalesce(confirmed_key_hash, p_key_hash)
     where id = b.id;
    r := public.pay_bill_pay(b.id, p_now);
    if (r->>'ok')::boolean is not true then raise exception 'receive_pay:%', r->>'code'; end if;
    return jsonb_build_object('ok', true, 'outcome', 'paid', 'tab_id', b.id);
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
end $$;

create or replace function public.pay_bill_unreceive(p_bill_id uuid, p_place_id uuid, p_now timestamptz default now())
returns jsonb language plpgsql security definer set search_path = public as $$
declare
  b public.pay_bills;
begin
  select * into b from public.pay_bills where id = p_bill_id;
  if not found then return jsonb_build_object('ok', false, 'code', 'gone'); end if;
  if b.place_id is distinct from p_place_id then return jsonb_build_object('ok', false, 'code', 'forbidden'); end if;
  perform public.pay_bill_lock(b.consumer_id);
  select * into b from public.pay_bills where id = p_bill_id for update;
  if b.status in ('accepted', 'paid') then return jsonb_build_object('ok', false, 'code', 'accepted'); end if;
  update public.pay_bills set received_version = null, received_at = null, received_key_hash = null,
         took_cents = null, updated_at = p_now
   where id = b.id and (received_version is not null or took_cents is not null);
  return jsonb_build_object('ok', true, 'outcome', 'undone');
end $$;

-- The owner's "cash received" in Business › Payments (MESITA-4502): the exact
-- amount the guest owes in cash pays the accepted bill.
create function public.pay_bill_cash_receive(
  p_bill_id uuid, p_place_id uuid, p_amount_cents integer, p_now timestamptz default now())
returns jsonb language plpgsql security definer set search_path = public as $$
declare
  b public.pay_bills;
  r jsonb;
begin
  select * into b from public.pay_bills where id = p_bill_id;
  if not found or b.tender is null or b.tender not in ('cash', 'credits') then
    return jsonb_build_object('ok', false, 'code', 'not_found');
  end if;
  if b.place_id is distinct from p_place_id then
    return jsonb_build_object('ok', false, 'code', 'forbidden');
  end if;
  perform public.pay_bill_lock(b.consumer_id);
  perform public.wallet_lock(b.consumer_id, b.place_id);
  select * into b from public.pay_bills where id = p_bill_id for update;
  if b.status = 'paid' then
    return jsonb_build_object('ok', true, 'outcome', 'already', 'tab_id', b.id, 'status', 'paid');
  end if;
  if b.status <> 'accepted' or b.ending_at is not null then
    return jsonb_build_object('ok', false, 'code', 'expired');
  end if;
  if p_amount_cents is distinct from b.cash_cents then
    return jsonb_build_object('ok', false, 'code', 'amount_changed', 'cash_cents', b.cash_cents);
  end if;
  update public.pay_bills set charging_at = coalesce(charging_at, p_now) where id = b.id;
  r := public.pay_bill_pay(b.id, p_now);
  if (r->>'ok')::boolean is not true then raise exception 'cash_receive_pay:%', r->>'code'; end if;
  return jsonb_build_object('ok', true, 'outcome', 'received', 'tab_id', b.id, 'status', 'paid');
end $$;

-- ── Who is still there, and the one door that ends a ticket ────────────────

create or replace function public.pay_bill_seen(
  p_bill_id uuid, p_side text, p_gone_seconds integer default 60, p_now timestamptz default now())
returns jsonb language plpgsql security definer set search_path = public as $$
declare
  b public.pay_bills;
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
  -- A side's silence counts from its last poll or from the bill's last change,
  -- whichever is later (MESITA-5271).
  other_at := greatest(coalesce(case when p_side = 'guest' then b.waiter_seen_at else b.guest_seen_at end, b.updated_at), b.updated_at);
  if other_at < p_now - make_interval(secs => p_gone_seconds) then
    return jsonb_build_object('ok', true, 'left', case when p_side = 'guest' then 'waiter' else 'guest' end,
      'deadline_passed', false, 'status', b.status);
  end if;
  return jsonb_build_object('ok', true, 'left', null, 'deadline_passed', false);
end $$;

-- THE ONE DOOR (MESITA-5236): either side's ✕, the timer and a silent side.
-- Open, sent or declined: status cancelled + who. Accepted: its payment row
-- fails (the held credit is free), status expired (timer) or cancelled, with
-- end_reason. Paid, or a payment going through: refused.
create or replace function public.pay_bill_end(
  p_bill_id uuid, p_by text, p_place_id uuid default null, p_consumer_id uuid default null, p_now timestamptz default now())
returns jsonb language plpgsql security definer set search_path = public as $$
declare
  b public.pay_bills;
  v_ended text;
  v_left text;
  v_reason text;
begin
  if p_by not in ('guest', 'waiter', 'timer', 'left:guest', 'left:waiter') then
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
           received_version = null, received_at = null, received_key_hash = null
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
         received_version = null, received_at = null, received_key_hash = null
   where id = b.id;
  return jsonb_build_object('ok', true, 'outcome', 'ended', 'ended_by', v_ended, 'left_by', v_left, 'status_before', b.status);
end $$;

-- ── The readers ─────────────────────────────────────────────────────────────

-- A Visit is a paid bill (MESITA-5452: pay_bills is the bill and its payment).
create or replace function public.place_visit_rows(p_place_id uuid, p_livemode boolean)
returns table(id uuid, consumer_id uuid, at timestamptz, status text, bill_cents integer, tip_cents integer,
              credit_cents integer, cash_bill_cents integer, cash_tip_cents integer, card_bill_cents integer,
              card_tip_cents integer, ticket text, refunded_cents bigint)
language sql stable security definer set search_path = public as $$
  select b.id, b.consumer_id, coalesce(b.paid_at, b.created_at), b.status, b.bill_cents, b.tip_cents,
         coalesce(b.credit_cents, 0),
         case when b.tender = 'cash' then coalesce(b.cash_cents, 0) - b.tip_cents else 0 end,
         case when b.tender = 'cash' then b.tip_cents else 0 end,
         case when b.tender = 'card' then coalesce(b.card_cents, 0) - b.tip_cents else 0 end,
         case when b.tender = 'card' then b.tip_cents else 0 end,
         b.ticket,
         (select coalesce(sum(p.refunded_cents + p.credit_refunded_cents), 0)::bigint
            from public.wallet_payments p where p.bill_id = b.id and p.paid_at is not null)
    from public.pay_bills b
   where b.place_id = p_place_id and b.livemode = p_livemode and b.status = 'paid'
$$;

create or replace function public.place_currency_open(p_place_id uuid)
returns boolean language sql stable security definer set search_path = public as $$
  select not exists (select 1 from public.loyalty_cards_contracts where place_id = p_place_id and ended_at is null)
     and not exists (select 1 from public.place_payment_accounts where place_id = p_place_id)
     and not exists (select 1 from public.wallet_entries where place_id = p_place_id)
     and not exists (select 1 from public.wallet_payments where place_id = p_place_id)
     and not exists (select 1 from public.wallet_purchases where place_id = p_place_id)
     and not exists (select 1 from public.pay_bills where place_id = p_place_id and status = 'paid')
     and not exists (select 1 from public.place_credit_lines where place_id = p_place_id and status = 'approved')
$$;

-- The held cards of ended bills, every one (the cron's sweep): no card pays a
-- bill now (MESITA-4708), so p_tab_id names nothing; the next PR drops it.
create or replace function public.wallet_released_holds(p_tab_id uuid default null, p_limit integer default 50)
returns table(id uuid, stripe_payment_intent_id text, stripe_account_id text)
language sql volatile security definer set search_path = public as $$
  select w.id, w.stripe_payment_intent_id, w.stripe_account_id
    from public.wallet_payments w
   where w.held_at is not null and w.hold_cancelled_at is null and w.paid_at is null
     and w.status in ('expired', 'failed') and w.stripe_payment_intent_id is not null
   order by w.updated_at
   limit greatest(p_limit, 0)
$$;

create or replace function public.wallet_refund_outside(p_payment_id uuid)
returns jsonb language plpgsql security definer set search_path = public as $$
declare
  v public.wallet_payments;
  c public.wallet_entries;
  v_credit integer;
  v_earn integer;
  v_take integer := 0;
  v_holds integer;
  v_reversed integer := 0;
  v_uncovered integer;
  v_status text;
begin
  select * into v from public.wallet_payments where id = p_payment_id for update;
  if not found then
    return jsonb_build_object('ok', false, 'code', 'not_found');
  end if;
  if v.outside_cents = 0 then
    return jsonb_build_object('ok', false, 'code', 'not_outside');
  end if;
  if v.paid_at is null then
    return jsonb_build_object('ok', false, 'code', 'not_paid');
  end if;
  if v.status in ('refunded', 'needs_review') then
    return jsonb_build_object('ok', true, 'outcome', 'already_refunded', 'status', v.status,
      'credit_refunded_cents', 0);
  end if;
  perform public.wallet_lock(v.consumer_id, v.place_id);

  v_credit := v.credit_cents - v.credit_refunded_cents;
  if v_credit > 0 then
    insert into public.wallet_entries (consumer_id, place_id, kind, amount_cents, currency, payment_id, livemode, available_at)
    values (v.consumer_id, v.place_id, 'refund', v_credit, v.currency, v.id, v.livemode, now());
  end if;

  -- The bill's cashback, this payment's share of it, up to the credit the
  -- guest still holds. While it is Pending the reversal lands with it, so it
  -- never eats other credit.
  if v.bill_id is not null then
    select * into c from public.wallet_entries where bill_id = v.bill_id and kind = 'cashback';
    if found then
      select case b.tender when 'cash' then coalesce(b.cash_cents, 0) - b.tip_cents
                           when 'card' then coalesce(b.card_cents, 0) - b.tip_cents else 0 end
        into v_earn
        from public.pay_bills b where b.id = v.bill_id;
      v_take := least(c.amount_cents,
        case when coalesce(v_earn, 0) <= 0 then c.amount_cents
             else (c.amount_cents::bigint * v.outside_cents / v_earn)::integer end);
      select greatest(available_cents + pending_cents - held_cents, 0) into v_holds
        from public.wallet_balance(v.consumer_id, v.place_id, v.currency, v.livemode);
      v_reversed := least(v_take, v_holds);
      if v_reversed > 0 then
        insert into public.wallet_entries (consumer_id, place_id, kind, amount_cents, currency, payment_id, livemode, available_at, reason)
        values (v.consumer_id, v.place_id, 'reversal', -v_reversed, v.currency, v.id, v.livemode,
                greatest(c.available_at, now()), 'refund');
      end if;
    end if;
  end if;

  v_uncovered := v.uncovered_cents + (v_take - v_reversed);
  v_status := case when v_uncovered > 0 then 'needs_review' else 'refunded' end;

  update public.wallet_payments
     set credit_refunded_cents = v.credit_cents, uncovered_cents = v_uncovered, status = v_status, updated_at = now()
   where id = v.id;

  return jsonb_build_object('ok', true, 'outcome', 'applied', 'status', v_status,
    'credit_refunded_cents', v_credit, 'cashback_reversed_cents', v_reversed, 'uncovered_cents', v_uncovered);
end $$;

-- Business › Monitor: a visit's cashback and payments follow the bill.
create or replace function public.place_monitor_list(
  p_place_id uuid, p_livemode boolean, p_kind text, p_customer text default null, p_id uuid default null, p_before jsonb default null)
returns jsonb language plpgsql stable security definer set search_path = public as $$
declare
  v_rank integer := coalesce((p_before ->> 'rank')::integer, 0);
  v_at timestamptz := (p_before ->> 'at')::timestamptz;
  v_id uuid := (p_before ->> 'id')::uuid;
  v_rows jsonb;
  v_next jsonb;
begin
  if p_kind not in ('visits', 'vouchers', 'gifts', 'payments', 'credits') then
    raise exception 'place_monitor_list: kind must be visits, vouchers, gifts, payments or credits';
  end if;

  with base as (
    -- Visits: the paid bills place_visit_rows keeps (MESITA-4682), with how
    -- each was settled. MESITA-5456: no bill is split; 'split', 'shares' and
    -- 'shares_total_cents' stay constant for the Business app.
    select t.id, t.at, 0 as rank,
           t.consumer_id, null::uuid as other_id,
           jsonb_build_object(
             'status', t.status,
             'bill_cents', t.bill_cents,
             'tip_cents', t.tip_cents,
             'card_cents', t.card_bill_cents,
             'credit_cents', t.credit_cents,
             'outside_cents', t.cash_bill_cents,
             'split', false,
             'shares', 0,
             'shares_total_cents', 0,
             'ticket', t.ticket,
             -- MESITA-4703: the cashback this bill earned (MESITA-4698), 0 when none.
             'cashback_cents', coalesce((select sum(e.amount_cents) from public.wallet_entries e
                                          where e.bill_id = t.id and e.kind = 'cashback'), 0)) as payload,
           coalesce((select jsonb_agg(jsonb_build_object('kind', 'payment', 'id', p.id) order by p.created_at)
                       from public.wallet_payments p
                      where p.bill_id = t.id and p.paid_at is not null), '[]'::jsonb) as links
      from public.place_visit_rows(p_place_id, p_livemode) t
     where p_kind = 'visits'
    union all
    -- MESITA-5275: a checkout that ended Not paid, with why: who ended it
    -- (ended_by guest · waiter · timer), the side that went silent (left_by),
    -- or the guest's "not my bill". Nothing was paid, so no links.
    select pb.id, pb.updated_at, 0, pb.consumer_id, null::uuid,
           jsonb_build_object(
             'status', 'not_paid',
             'bill_cents', pb.bill_cents,
             'tip_cents', pb.tip_cents,
             'ended_by', pb.ended_by,
             'left_by', pb.left_by,
             'not_mine', pb.not_mine),
           '[]'::jsonb
      from public.pay_bills pb
     where p_kind = 'visits'
       and pb.place_id = p_place_id and pb.livemode = p_livemode
       and (pb.ended_by is not null or pb.left_by is not null or pb.not_mine
            or pb.status in ('cancelled', 'expired'))
    union all
    -- Vouchers: paid prepayments.
    select v.id, v.paid_at, 0, v.consumer_id, null::uuid,
           jsonb_build_object(
             'status', v.status,
             'voucher', v.voucher,
             'amount_cents', v.amount_cents,
             'bonus_cents', v.bonus_cents,
             'refunded_cents', v.refunded_cents,
             'currency', v.currency),
           coalesce((select jsonb_agg(jsonb_build_object('kind', 'credit', 'id', e.id) order by e.created_at)
                       from public.wallet_entries e where e.purchase_id = v.id), '[]'::jsonb)
      from public.wallet_purchases v
     where p_kind = 'vouchers'
       and v.place_id = p_place_id and v.livemode = p_livemode and v.paid_at is not null
    union all
    -- Payments (MESITA-4682, Pato: "just mention the Stripe Payments
    -- events"): card charges only. Cash and credit live on Visits.
    select p.id, p.paid_at, 0, p.consumer_id, null::uuid,
           jsonb_build_object(
             'status', p.status,
             'amount_cents', p.amount_cents,
             'credit_cents', p.credit_cents,
             'card_cents', p.card_cents,
             'outside_cents', p.outside_cents,
             'tip_cents', p.tip_cents,
             'refunded_cents', p.refunded_cents,
             'credit_refunded_cents', p.credit_refunded_cents,
             'currency', p.currency),
           (case when p.bill_id is not null then jsonb_build_array(jsonb_build_object('kind', 'visit', 'id', p.bill_id)) else '[]'::jsonb end)
           || coalesce((select jsonb_agg(jsonb_build_object('kind', 'credit', 'id', e.id) order by e.created_at)
                          from public.wallet_entries e where e.payment_id = p.id), '[]'::jsonb)
      from public.wallet_payments p
     where p_kind = 'payments'
       and p.place_id = p_place_id and p.livemode = p_livemode and p.paid_at is not null
       and p.card_cents > 0
    union all
    -- Credits: every wallet_entries row, the ledger itself.
    select e.id, e.created_at, 0, e.consumer_id,
           case e.kind when 'gift_out' then g.recipient_id
                       when 'gift_in' then g.sender_id
                       when 'gift_back' then g.recipient_id end,
           jsonb_build_object(
             'kind', e.kind,
             'reason', e.reason,
             'amount_cents', e.amount_cents,
             'currency', e.currency,
             'gift_status', g.status,
             'voucher', pu.voucher),
           (case when e.purchase_id is not null then jsonb_build_array(jsonb_build_object('kind', 'voucher', 'id', e.purchase_id)) else '[]'::jsonb end)
           || (case when e.payment_id is not null then jsonb_build_array(jsonb_build_object('kind', 'payment', 'id', e.payment_id)) else '[]'::jsonb end)
           || (case when coalesce(pay.bill_id, e.bill_id) is not null
                    then jsonb_build_array(jsonb_build_object('kind', 'visit', 'id', coalesce(pay.bill_id, e.bill_id))) else '[]'::jsonb end)
      from public.wallet_entries e
      left join public.wallet_gifts g on g.id = e.gift_id
      left join public.wallet_purchases pu on pu.id = e.purchase_id
      left join public.wallet_payments pay on pay.id = e.payment_id
     where p_kind = 'credits'
       and e.place_id = p_place_id and e.livemode = p_livemode
    union all
    -- Gifts (MESITA-4555): one row per gift link at the place: the sender is
    -- the row's guest, the friend who took it the other guest.
    select g.id, g.created_at, 0, g.sender_id, g.recipient_id,
           jsonb_build_object(
             'status', g.status,
             'amount_cents', g.amount_cents,
             'currency', g.currency,
             'claimed_at', g.claimed_at,
             'taken_back_at', g.taken_back_at),
           '[]'::jsonb
      from public.wallet_gifts g
     where p_kind = 'gifts'
       and g.place_id = p_place_id and g.livemode = p_livemode
  ), filtered as (
    select b.*
      from base b
     where (p_id is null or b.id = p_id
            or b.links @> jsonb_build_array(jsonb_build_object('id', p_id::text)))
       and (p_customer is null
            or public.place_customer_key(p_place_id, b.consumer_id) = p_customer
            or public.place_customer_key(p_place_id, b.other_id) = p_customer)
  ), page as (
    select f.*
      from filtered f
     where p_before is null
        or f.rank > v_rank
        or (f.rank = v_rank and (f.at, f.id) < (v_at, v_id))
     order by f.rank, f.at desc, f.id desc
     limit 51
  ), named as (
    select page.*,
           row_number() over (order by page.rank, page.at desc, page.id desc) as n,
           coalesce(nullif(btrim(c.full_name), ''), nullif(btrim(c.first_name), '')) as guest_name,
           u.email as guest_email,
           coalesce(nullif(btrim(oc.full_name), ''), nullif(btrim(oc.first_name), '')) as other_name,
           ou.email as other_email
      from page
      left join public.consumers c on c.id = page.consumer_id
      left join auth.users u on u.id = page.consumer_id
      left join public.consumers oc on oc.id = page.other_id
      left join auth.users ou on ou.id = page.other_id
  )
  select
    coalesce(jsonb_agg(jsonb_build_object(
      'id', n.id,
      'at', n.at,
      'rank', n.rank,
      'customer', public.place_customer_key(p_place_id, n.consumer_id),
      'other_customer', public.place_customer_key(p_place_id, n.other_id),
      'guest_name', n.guest_name,
      'guest_email', n.guest_email,
      'other_name', n.other_name,
      'other_email', n.other_email,
      'face', public.place_guest_face(n.consumer_id),
      'other_face', public.place_guest_face(n.other_id),
      'payload', n.payload,
      'links', n.links
    ) order by n.n) filter (where n.n <= 50), '[]'::jsonb),
    (select jsonb_build_object('rank', x.rank, 'at', x.at, 'id', x.id)
       from named x where x.n = 50 and exists (select 1 from named y where y.n = 51))
    into v_rows, v_next
    from named n;

  return jsonb_build_object('rows', v_rows, 'next', v_next);
end $$;

-- Business › Customers: a paid bill makes a customer.
create or replace function public.place_customers(
  p_place_id uuid, p_livemode boolean, p_customer text default null, p_before jsonb default null)
returns jsonb language plpgsql stable security definer set search_path = public as $$
declare
  v_owed bigint := (p_before ->> 'owed')::bigint;
  v_seen timestamptz := (p_before ->> 'last_seen')::timestamptz;
  v_key text := p_before ->> 'key';
  v_count integer;
  v_total bigint;
  v_rows jsonb;
  v_next jsonb;
begin
  with seen as (
    select t.consumer_id, coalesce(t.paid_at, t.created_at) as at
      from public.pay_bills t
     where t.place_id = p_place_id and t.livemode = p_livemode and t.consumer_id is not null and t.status = 'paid'
    union all
    select p.consumer_id, coalesce(p.paid_at, p.created_at)
      from public.wallet_payments p
     where p.place_id = p_place_id and p.livemode = p_livemode and p.consumer_id is not null and p.paid_at is not null
    union all
    select v.consumer_id, v.paid_at
      from public.wallet_purchases v
     where v.place_id = p_place_id and v.livemode = p_livemode and v.consumer_id is not null and v.paid_at is not null
    union all
    select e.consumer_id, e.created_at
      from public.wallet_entries e
     where e.place_id = p_place_id and e.livemode = p_livemode and e.consumer_id is not null
    union all
    -- A save of the place makes a customer before any visit (MESITA-4682).
    select a.consumer_id, a.created_at
      from public.place_activity a
      join public.consumers c on c.id = a.consumer_id and c.deleted_at is null
     where a.place_id = p_place_id and a.kind = 'saved' and not a.quiet
  ), people as (
    select s.consumer_id,
           public.place_customer_key(p_place_id, s.consumer_id) as key,
           max(s.at) as last_seen,
           coalesce((select sum(e.amount_cents)
                       from public.wallet_entries e
                      where e.place_id = p_place_id and e.livemode = p_livemode
                        and e.consumer_id = s.consumer_id), 0)::bigint as owed
      from seen s
     group by s.consumer_id
  ), totals as (
    select count(*)::int as n, coalesce(sum(owed), 0)::bigint as owed from people
  ), page as (
    select p.*
      from people p
     where (p_customer is null or p.key = p_customer)
       and (p_before is null
            or p.owed < v_owed
            or (p.owed = v_owed and (p.last_seen, p.key) < (v_seen, v_key)))
     order by p.owed desc, p.last_seen desc, p.key desc
     limit 51
  ), visits as (
    select * from public.place_visit_rows(p_place_id, p_livemode)
  ), named as (
    select page.*,
           row_number() over (order by page.owed desc, page.last_seen desc, page.key desc) as n,
           coalesce(nullif(btrim(c.full_name), ''), nullif(btrim(c.first_name), '')) as guest_name,
           u.email as guest_email,
           exists (select 1 from public.place_activity a
                    where a.place_id = p_place_id and a.consumer_id = page.consumer_id
                      and a.kind = 'saved' and not a.quiet) as saved,
           (select count(*)::int from visits v
             where v.consumer_id = page.consumer_id and v.status = 'paid') as visit_count,
           (select coalesce(sum(coalesce(v.bill_cents, 0) + coalesce(v.tip_cents, 0) - v.refunded_cents), 0)::bigint
              from visits v
             where v.consumer_id = page.consumer_id and v.status = 'paid') as spent,
           (select count(*)::int from public.wallet_purchases w
             where w.place_id = p_place_id and w.livemode = p_livemode and w.consumer_id = page.consumer_id
               and w.paid_at is not null and w.status <> 'refunded') as vouchers
      from page
      left join public.consumers c on c.id = page.consumer_id
      left join auth.users u on u.id = page.consumer_id
  )
  select
    (select n from totals),
    (select owed from totals),
    coalesce(jsonb_agg(jsonb_build_object(
      'customer', n.key,
      'owed_cents', n.owed,
      'last_seen', n.last_seen,
      'guest_name', n.guest_name,
      'guest_email', n.guest_email,
      'face', public.place_guest_face(n.consumer_id),
      'saved', n.saved,
      'visits', n.visit_count,
      'spent_cents', greatest(n.spent, 0),
      'vouchers', n.vouchers
    ) order by n.n) filter (where n.n <= 50), '[]'::jsonb),
    (select jsonb_build_object('owed', x.owed, 'last_seen', x.last_seen, 'key', x.key)
       from named x where x.n = 50 and exists (select 1 from named y where y.n = 51))
    into v_count, v_total, v_rows, v_next
    from named n;

  return jsonb_build_object('count', v_count, 'owed_cents', v_total, 'rows', v_rows, 'next', v_next);
end $$;

-- Business › Payments' money summary: a bill's payment rows are one bill.
create or replace function public.place_money_summary(
  p_place_id uuid, p_from timestamptz, p_to timestamptz, p_livemode boolean,
  p_before timestamptz default null, p_before_id uuid default null)
returns jsonb language plpgsql stable security definer set search_path = public as $$
declare
  v_received bigint;
  v_fee bigint;
  v_tips bigint;
  v_available bigint;
  v_pending bigint;
  v_share jsonb;
  v_rows jsonb;
  v_next jsonb;
begin
  with pu as (
    select amount_cents - refunded_cents as received, application_fee_cents - fee_refunded_cents as fee, 0 as tips
      from public.wallet_purchases
     where place_id = p_place_id and livemode = p_livemode and paid_at is not null
       and created_at >= p_from and created_at < p_to
  ), py as (
    select card_cents - (refunded_cents - tip_refunded_cents)
             + case when outside_cents > 0 and status not in ('refunded', 'needs_review') then outside_cents else 0 end
             as received,
           application_fee_cents - fee_refunded_cents as fee,
           case when outside_cents > 0 or part = 'outside' then 0 else tip_cents - tip_refunded_cents end as tips
      from public.wallet_payments
     where place_id = p_place_id and livemode = p_livemode and paid_at is not null
       and created_at >= p_from and created_at < p_to
  ), al as (select * from pu union all select * from py)
  select coalesce(sum(received), 0), coalesce(sum(fee), 0), coalesce(sum(tips), 0)
    into v_received, v_fee, v_tips
    from al;

  select coalesce(sum(amount_cents) filter (where available_at <= now()), 0),
         coalesce(sum(amount_cents) filter (where available_at > now()), 0)
    into v_available, v_pending
    from public.wallet_entries
   where place_id = p_place_id and livemode = p_livemode;

  -- One bill per charge or bill: a bill's payment rows are one bill.
  with bills as (
    select coalesce(bill_id, id) as bill, bool_or(confirmed_by = 'waiter') as received
      from public.wallet_payments
     where place_id = p_place_id and livemode = p_livemode and paid_at is not null
       and (charge_amount_cents is not null or bill_id is not null)
       and created_at >= p_from and created_at < p_to
     group by coalesce(bill_id, id)
  )
  select jsonb_build_object('received', count(*) filter (where received), 'total', count(*))
    into v_share
    from bills;

  with r as (
    select 'voucher'::text as kind, p.id, p.created_at, p.paid_at, p.status, p.voucher, null::text as ticket,
           p.amount_cents as amount_cents, 0 as credit_cents, p.amount_cents as card_cents, 0 as tip_cents,
           p.refunded_cents, p.consumer_id,
           null::text as confirmed_by, 0 as outside_cents, null::integer as charge_amount_cents,
           null::uuid as bill_id, null::text as part
      from public.wallet_purchases p
     where p.place_id = p_place_id and p.livemode = p_livemode and p.paid_at is not null
       and p.created_at >= p_from and p.created_at < p_to
    union all
    select 'payment'::text, y.id, y.created_at, y.paid_at, y.status, null::text, y.ticket,
           y.amount_cents + y.tip_cents, y.credit_cents, y.card_cents, y.tip_cents,
           y.refunded_cents + y.credit_refunded_cents, y.consumer_id,
           y.confirmed_by, y.outside_cents, y.charge_amount_cents,
           y.bill_id, y.part
      from public.wallet_payments y
     where y.place_id = p_place_id and y.livemode = p_livemode and y.paid_at is not null
       and y.created_at >= p_from and y.created_at < p_to
  ), page as (
    select r.* from r
     where p_before is null
        or r.created_at < p_before
        or (p_before_id is not null and r.created_at = p_before and r.id < p_before_id)
     order by r.created_at desc, r.id desc
     limit 51
  ), named as (
    select page.*,
           row_number() over (order by page.created_at desc, page.id desc) as n,
           coalesce(nullif(btrim(c.full_name), ''), nullif(btrim(c.first_name), '')) as guest_name,
           u.email as guest_email
      from page
      left join public.consumers c on c.id = page.consumer_id
      left join auth.users u on u.id = page.consumer_id
  )
  select coalesce(jsonb_agg(jsonb_build_object(
           'kind', kind, 'id', id, 'created_at', created_at, 'paid_at', paid_at, 'status', status,
           'voucher', voucher, 'ticket', ticket, 'amount_cents', amount_cents, 'credit_cents', credit_cents,
           'card_cents', card_cents, 'tip_cents', tip_cents, 'refunded_cents', refunded_cents,
           'confirmed_by', confirmed_by, 'outside_cents', outside_cents, 'charge_amount_cents', charge_amount_cents,
           'bill_id', bill_id, 'part', part,
           'guest_name', guest_name, 'guest_email', guest_email)
           order by created_at desc, id desc) filter (where n <= 50), '[]'::jsonb),
         (select jsonb_build_object('created_at', x.created_at, 'id', x.id)
            from named x where x.n = 50 and exists (select 1 from named y where y.n = 51))
    into v_rows, v_next
    from named;

  return jsonb_build_object(
    'received_cents', v_received, 'fee_cents', v_fee, 'tips_cents', v_tips,
    'available_cents', v_available, 'pending_cents', v_pending,
    'received_share', v_share,
    'rows', v_rows, 'next', v_next);
end $$;

-- admin Reset: an accepted live bill is open money (pay_tabs held none since
-- MESITA-5239; every tab was a paid copy).
create or replace function public.admin_reset_database()
 returns jsonb
 language plpgsql
 security definer
 set search_path to 'pg_catalog', 'public', 'auth'
as $function$
declare
  keep_tables text[];
  wipe_tables text[];
  deleted_users bigint;
  deleted_flow_states bigint;
  missing_required text[];
  open_money jsonb;
  open_money_count bigint;
  live_rows jsonb;
  live_table text;
  live_sample jsonb;
  stripe_accounts text[];
  stripe_customers text[];
begin
  select coalesce(array_agg(p.table_name order by p.table_name), '{}'::text[])
    into keep_tables
    from public.admin_reset_preserve p;

  if not ('admin_reset_preserve' = any (keep_tables)) then
    keep_tables := keep_tables || array['admin_reset_preserve'];
  end if;

  select array_agg(r order by r) into missing_required
    from unnest(array[
      'app_config',
      'super_admins',
      'place_categories',
      'place_families',
      'place_tags',
      'consumer_code_counter'
    ]) r
   where not (r = any (keep_tables));
  if missing_required is not null then
    raise exception
      'admin_reset_preserve is missing required survivor(s): %. Refusing to wipe.',
      missing_required;
  end if;

  if not exists (select 1 from public.super_admins) then
    raise exception
      'super_admins is empty: the wipe would delete every auth user, including yours, and leave nobody able to re-grant admin. Refusing to wipe.';
  end if;

  -- Guard: open LIVE money. Test mode does not block (MESITA-4995).
  -- Lists at most 50 rows; open_money_count is the total.
  -- wallet_refund_attempts has no livemode of its own; it blocks only
  -- through a live payment or purchase.
  with open_rows as (
    select 'wallet_payments' as tbl, id::text as id, status, created_at
      from public.wallet_payments
     where livemode is true and status in ('opening', 'open', 'needs_review')
    union all
    select 'wallet_purchases', id::text, status, created_at
      from public.wallet_purchases
     where livemode is true and status in ('opening', 'open', 'needs_review')
    union all
    select 'premier_refill_purchases', id::text, status, created_at
      from public.premier_refill_purchases
     where livemode is true and status in ('open', 'paid', 'refund_needed')
    union all
    -- An accepted bill holds the guest's credit until it is paid or ends.
    select 'pay_bills', id::text, status, created_at
      from public.pay_bills
     where livemode is true and status = 'accepted'
    union all
    select 'wallet_refund_attempts', r.id::text, r.status, r.created_at
      from public.wallet_refund_attempts r
     where r.status = 'pending'
       and (
         exists (
           select 1 from public.wallet_purchases pu
            where pu.id = r.purchase_id and pu.livemode is true
         )
         or exists (
           select 1 from public.wallet_payments p
            where p.id = r.payment_id and p.livemode is true
         )
       )
  )
  select count(*),
         coalesce(
           (select jsonb_agg(jsonb_build_object('table', o.tbl, 'id', o.id, 'status', o.status)
                             order by o.created_at desc)
              from (select * from open_rows order by created_at desc limit 50) o),
           '[]'::jsonb)
    into open_money_count, open_money
    from open_rows;

  -- Guard: live Stripe objects, in every public table with a livemode
  -- column. Up to 5 sample ids per table (the Stripe id where the table has
  -- one, else the row id).
  live_rows := '[]'::jsonb;
  for live_table in
    select c.table_name
      from information_schema.columns c
      join information_schema.tables t
        on t.table_schema = c.table_schema and t.table_name = c.table_name
     where c.table_schema = 'public'
       and c.column_name = 'livemode'
       and t.table_type = 'BASE TABLE'
     order by c.table_name
  loop
    execute format(
      'select coalesce(jsonb_agg(jsonb_build_object(''table'', %L, ''id'', '
        || 'coalesce(j->>''stripe_account_id'', j->>''stripe_customer'', j->>''id'', ''?''))), ''[]''::jsonb) '
        || 'from (select to_jsonb(x) as j from public.%I x where x.livemode is true limit 5) s',
      live_table, live_table)
      into live_sample;
    live_rows := live_rows || live_sample;
  end loop;

  if open_money_count > 0 or jsonb_array_length(live_rows) > 0 then
    return jsonb_build_object(
      'ok', false,
      'refused', to_jsonb(array_remove(array[
        case when open_money_count > 0 then 'open_money' end,
        case when jsonb_array_length(live_rows) > 0 then 'livemode' end
      ], null)),
      'open_money', open_money,
      'open_money_count', open_money_count,
      'livemode_rows', live_rows
    );
  end if;

  -- What the wipe strands in Stripe (test mode, by the guard above).
  select coalesce(array_agg(distinct a.stripe_account_id order by a.stripe_account_id), '{}'::text[])
    into stripe_accounts
    from public.place_payment_accounts a
   where a.stripe_account_id is not null;

  select coalesce(array_agg(distinct s.customer_id order by s.customer_id), '{}'::text[])
    into stripe_customers
    from (
      select pc.stripe_customer as customer_id from public.premier_customers pc
    ) s
   where s.customer_id is not null;

  select coalesce(array_agg(format('public.%I', c.relname) order by c.relname), '{}'::text[])
    into wipe_tables
    from pg_class c
    join pg_namespace n on n.oid = c.relnamespace
   where n.nspname = 'public'
     and c.relkind in ('r', 'p')
     and not c.relispartition
     and c.relname <> all (keep_tables)
     and not exists (
       select 1 from pg_depend d
        where d.objid = c.oid
          and d.classid = 'pg_class'::regclass
          and d.deptype = 'e'
     );

  if coalesce(array_length(wipe_tables, 1), 0) > 0 then
    execute format(
      'truncate table %s restart identity cascade',
      array_to_string(wipe_tables, ', ')
    );
  end if;

  update public.consumer_code_counter set next_value = 0 where id = 1;

  perform public.seed_place_families();
  perform public.seed_place_categories();
  perform public.seed_place_tags();

  delete from auth.users u
  where not exists (
    select 1
    from public.super_admins sa
    where (u.email is not null and lower(u.email) = lower(sa.email))
       or (sa.user_id is not null and sa.user_id = u.id)
  );
  get diagnostics deleted_users = row_count;

  delete from auth.flow_state f
   where f.user_id is null
      or not exists (select 1 from auth.users u where u.id = f.user_id);
  get diagnostics deleted_flow_states = row_count;

  return jsonb_build_object(
    'ok', true,
    'truncated_tables', coalesce(array_length(wipe_tables, 1), 0),
    'preserved_tables', coalesce(array_length(keep_tables, 1), 0),
    'deleted_auth_users', deleted_users,
    'deleted_flow_states', deleted_flow_states,
    'stripe_left_behind', jsonb_build_object(
      'connected_accounts', to_jsonb(stripe_accounts),
      'customers', to_jsonb(stripe_customers)
    ),
    'reset_at', now()
  );
end;
$function$;

-- ── Only the service role calls them ───────────────────────────────────────

do $grants$
declare f text;
begin
  foreach f in array array[
    'public.pay_bill_lock(uuid)',
    'public.pay_code_set(uuid, text, text, interval, timestamptz, uuid)',
    'public.pay_code_draft(text, integer, integer, text, timestamptz)',
    'public.pay_code_place(text, uuid, timestamptz)',
    'public.pay_bill_pay(uuid, timestamptz)',
    'public.pay_bill_reissue_token(uuid, uuid, text, timestamptz)',
    'public.pay_bill_cash_receive(uuid, uuid, integer, timestamptz)'
  ] loop
    execute format('revoke all on function %s from public, anon, authenticated', f);
    execute format('grant execute on function %s to service_role', f);
  end loop;
end $grants$;
