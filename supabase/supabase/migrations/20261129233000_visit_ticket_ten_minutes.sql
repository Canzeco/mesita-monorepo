-- MESITA-5236 (Pato, 2026-11-29) — THE VISIT TICKET HAS TEN MINUTES, AND AN ✕ ON BOTH SIDES
--   "after one ticket is started (after someone scans the ticket) you have 10
--   minutes to terminate ticket either good or bad. both sides see the timer.
--   if someone disconnects or cancels, then the ticket cancels. if someone
--   cancels, then the ticket and deal is gone. if the timer ends, the ticket
--   is canceled."
--
-- 1. deadline_at: the ticket's one clock, created_at + 10 minutes, never moved
--    (Send, Decline and Pay no longer push it). expires_at follows it.
-- 2. ended_by: who ended a bad ticket (guest | waiter | timer); left_by stays
--    MESITA-5230's "went silent". At most one is set; both null on a
--    cancelled row = a wrong-code closure.
-- 3. pay_bill_end: the one door that ends a ticket, for either side, the timer
--    and a silent side. An accepted bill keeps status 'accepted' (the table
--    ties it to attempt_id): the EF releases its attempt first, then calls
--    this again to write who ended it.
-- 4. Past the deadline every SQL path only refuses ('ended'); the ending is
--    written by the EF (poll, tap or the settle cron), which also tells the
--    guest and logs it.
-- 5. pay_bill_seen reports deadline_passed and watches every live status;
--    before the bill is sent (open, declined) only the waiter is watched — a
--    guest locks the phone while the waiter types.
-- Lock order everywhere: guest, (guest, place), bill row, attempt.

-- ── 1. Columns ──────────────────────────────────────────────────────────────
alter table public.pay_bills
  add column if not exists deadline_at timestamptz,
  add column if not exists ended_by text check (ended_by in ('guest', 'waiter', 'timer'));

comment on column public.pay_bills.deadline_at is
  'MESITA-5236: the ticket ends at this time unless paid; created_at + 10 minutes, never moved.';
comment on column public.pay_bills.ended_by is
  'MESITA-5236: who ended a bad ticket (guest, waiter or the timer). left_by (MESITA-5230) is a silent side.';

-- Live tickets keep at least the time they had, so nothing in flight dies at
-- deploy; ended ones take the plain rule.
update public.pay_bills b
   set deadline_at = greatest(b.created_at + interval '10 minutes',
                              coalesce((select a.expires_at from public.guest_pay_attempts a
                                         where a.id = b.attempt_id and a.status in ('opening', 'due')),
                                       b.expires_at))
 where b.deadline_at is null
   and (b.status in ('open', 'sent', 'declined')
        or (b.status = 'accepted' and exists (select 1 from public.guest_pay_attempts a
                                               where a.id = b.attempt_id and a.status in ('opening', 'due'))));
update public.pay_bills set deadline_at = created_at + interval '10 minutes' where deadline_at is null;
update public.pay_bills set expires_at = deadline_at where status in ('open', 'sent', 'declined') and expires_at <> deadline_at;
alter table public.pay_bills alter column deadline_at set not null,
  alter column deadline_at set default (now() + interval '10 minutes');

create index if not exists pay_bills_live_deadline
  on public.pay_bills (livemode, deadline_at)
  where status in ('open', 'sent', 'declined', 'accepted') and ended_by is null and left_by is null;

-- ── 2. Open: ten minutes from the scan ──────────────────────────────────────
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
    select consumer_id into v_consumer from public.pay_guest_codes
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
  insert into public.pay_bills (consumer_id, place_id, livemode, currency, staff_key_hash,
                                deadline_at, expires_at, created_at, updated_at)
  values (v_consumer, p_place_id, p_livemode, lower(p_currency), p_key_hash,
          p_now + interval '10 minutes', p_now + interval '10 minutes', p_now, p_now)
  returning * into b;
  return jsonb_build_object('ok', true, 'outcome', 'opened', 'bill_id', b.id, 'deadline_at', b.deadline_at);
end;
$function$;
revoke all on function public.pay_bill_open(text, uuid, uuid, text, boolean, text, timestamptz) from public, anon, authenticated;
grant execute on function public.pay_bill_open(text, uuid, uuid, text, boolean, text, timestamptz) to service_role;

-- ── 3. Send: the window no longer moves ─────────────────────────────────────
create or replace function public.pay_bill_send(
  p_bill_id uuid, p_place_id uuid, p_version integer, p_bill_cents integer, p_tip_cents integer,
  p_key_hash text, p_window_minutes integer default 15, p_now timestamptz default now(),
  p_waiter_id uuid default null, p_waiter_name text default null)
 returns jsonb
 language plpgsql
 security definer
 set search_path to 'public'
as $function$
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
         quote = q, staff_key_hash = p_key_hash, waiter_id = p_waiter_id, waiter_name = p_waiter_name, updated_at = p_now,
         received_version = null, received_at = null, received_key_hash = null, received_waiter_id = null,
         expires_at = b.deadline_at
   where id = b.id returning * into b;
  return jsonb_build_object('ok', true, 'outcome', 'sent', 'version', b.version, 'expires_at', b.deadline_at, 'deadline_at', b.deadline_at);
end;
$function$;
revoke all on function public.pay_bill_send(uuid, uuid, integer, integer, integer, text, integer, timestamptz, uuid, text) from public, anon, authenticated;
grant execute on function public.pay_bill_send(uuid, uuid, integer, integer, integer, text, integer, timestamptz, uuid, text) to service_role;

-- ── 4. Accept: refuses an ended ticket; the hold dies with it ───────────────
create or replace function public.pay_bill_accept(
  p_bill_id uuid, p_consumer_id uuid, p_version integer, p_token_hash text,
  p_window_minutes integer default 60, p_now timestamptz default now())
 returns jsonb
 language plpgsql
 security definer
 set search_path to 'public'
as $function$
declare
  b public.pay_bills;
  a public.guest_pay_attempts;
  q jsonb;
  r jsonb;
  v_msg text;
  v_why jsonb;
  v_ready boolean;
  v_window integer;
begin
  select * into b from public.pay_bills where id = p_bill_id and consumer_id = p_consumer_id;
  if not found then return jsonb_build_object('ok', false, 'code', 'gone'); end if;
  perform public.pay_guest_lock(p_consumer_id);
  perform public.wallet_lock(p_consumer_id, b.place_id);
  select * into b from public.pay_bills where id = p_bill_id for update;

  if b.status = 'accepted' then
    select * into a from public.guest_pay_attempts where id = b.attempt_id;
    if a.status = 'released' then return jsonb_build_object('ok', false, 'code', 'already_final', 'end_reason', a.end_reason); end if;
    return jsonb_build_object('ok', true, 'outcome', 'replayed', 'attempt_id', a.id, 'status', a.status, 'tab_id', a.tab_id);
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
           received_version = null, received_at = null, received_key_hash = null, received_waiter_id = null
     where id = b.id;
    return jsonb_build_object('ok', false, 'code', 'quote_changed', 'version', b.version + 1);
  end if;

  v_ready := b.received_version is not distinct from b.version
    and (b.received_waiter_id is null or exists (
      select 1 from public.place_waiters w where w.id = b.received_waiter_id and w.removed_at is null));
  -- pay_guest_begin wants whole minutes (at least five); the real end is set
  -- to the ticket's deadline right after.
  v_window := greatest(ceil(extract(epoch from (b.deadline_at - p_now)) / 60)::integer, 5);

  begin
    r := public.pay_guest_begin(
      b.consumer_id, b.place_id, b.currency, b.livemode, p_token_hash,
      b.bill_cents, (q->>'credit_cents')::integer, (q->>'outside_bill_cents')::integer, b.tip_cents,
      0, 0, b.id, null, 0, v_window, p_now);
    update public.guest_pay_attempts
       set cashback_line = q->>'line', cashback_bps = (q->>'cashback_bps')::integer, expires_at = b.deadline_at
     where id = (r->>'attempt_id')::uuid
     returning * into a;
    if v_ready then
      r := public.pay_guest_claim_confirm(a.id, b.place_id, b.received_key_hash, p_now);
      if (r->>'ok')::boolean is not true then raise exception 'accept_claim:%', r->>'code'; end if;
      r := public.pay_guest_close(a.id, p_now);
      if (r->>'ok')::boolean is not true then raise exception 'accept_close:%', r->>'code'; end if;
    end if;
  exception
    when unique_violation then
      return jsonb_build_object('ok', false, 'code', 'too_many_open');
    when raise_exception then
      v_msg := sqlerrm;
      if v_msg not like 'guest_refused:%' then raise; end if;
      v_why := substr(v_msg, length('guest_refused:') + 1)::jsonb;
      if v_why->>'code' in ('insufficient', 'parts') then
        update public.pay_bills
           set version = b.version + 1, updated_at = p_now,
               quote = public.pay_bill_quote(b.consumer_id, b.place_id, b.currency, b.livemode, b.bill_cents, b.tip_cents, p_now),
               received_version = null, received_at = null, received_key_hash = null, received_waiter_id = null
         where id = b.id;
        return jsonb_build_object('ok', false, 'code', 'quote_changed', 'version', b.version + 1);
      end if;
      return v_why || jsonb_build_object('ok', false);
  end;

  update public.pay_bills set status = 'accepted', attempt_id = a.id, updated_at = p_now,
         received_version = null, received_at = null, received_key_hash = null, received_waiter_id = null
   where id = b.id;
  select * into a from public.guest_pay_attempts where id = a.id;
  return jsonb_build_object('ok', true, 'outcome', 'accepted', 'attempt_id', a.id, 'status', a.status, 'tab_id', a.tab_id);
end;
$function$;
revoke all on function public.pay_bill_accept(uuid, uuid, integer, text, integer, timestamptz) from public, anon, authenticated;
grant execute on function public.pay_bill_accept(uuid, uuid, integer, text, integer, timestamptz) to service_role;

-- ── 5. Receive: refuses an ended ticket before anything is confirmed ────────
create or replace function public.pay_bill_receive(
  p_bill_id uuid, p_place_id uuid, p_version integer, p_key_hash text, p_waiter_id uuid,
  p_now timestamptz default now())
 returns jsonb
 language plpgsql
 security definer
 set search_path to 'public'
as $function$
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
           received_version = null, received_at = null, received_key_hash = null, received_waiter_id = null
     where id = b.id;
    return jsonb_build_object('ok', false, 'code', 'stale', 'version', b.version + 1);
  end if;
  update public.pay_bills
     set received_version = b.version, received_at = p_now, received_key_hash = p_key_hash,
         received_waiter_id = p_waiter_id, took_cents = (q->>'outside_cents')::integer, updated_at = p_now
   where id = b.id;
  return jsonb_build_object('ok', true, 'outcome', 'ready');
end;
$function$;
revoke all on function public.pay_bill_receive(uuid, uuid, integer, text, uuid, timestamptz) from public, anon, authenticated;
grant execute on function public.pay_bill_receive(uuid, uuid, integer, text, uuid, timestamptz) to service_role;

-- ── 6. Decline: the clock stays; Not my bill is the guest's ending ──────────
create or replace function public.pay_bill_decline(
  p_bill_id uuid, p_consumer_id uuid, p_version integer, p_not_mine boolean default false, p_now timestamptz default now())
 returns jsonb
 language plpgsql
 security definer
 set search_path to 'public'
as $function$
declare
  b public.pay_bills;
begin
  perform public.pay_guest_lock(p_consumer_id);
  select * into b from public.pay_bills where id = p_bill_id and consumer_id = p_consumer_id for update;
  if not found then return jsonb_build_object('ok', false, 'code', 'gone'); end if;
  if b.status = 'accepted' then return jsonb_build_object('ok', false, 'code', 'accepted'); end if;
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
         received_version = null, received_at = null, received_key_hash = null, received_waiter_id = null
   where id = b.id;
  -- Not my bill: the QR that phone scanned is dead.
  if p_not_mine then
    delete from public.pay_guest_codes where consumer_id = p_consumer_id;
    update public.pay_bills set status = 'cancelled', not_mine = true, ended_by = 'guest', updated_at = p_now
     where consumer_id = p_consumer_id and place_id = b.place_id and status in ('open', 'declined')
       and ended_by is null and left_by is null;
  end if;
  return jsonb_build_object('ok', true, 'outcome', 'declined');
end;
$function$;
revoke all on function public.pay_bill_decline(uuid, uuid, integer, boolean, timestamptz) from public, anon, authenticated;
grant execute on function public.pay_bill_decline(uuid, uuid, integer, boolean, timestamptz) to service_role;

-- ── 7. The one door that ends a ticket ──────────────────────────────────────
-- p_by: guest | waiter | timer | left:guest | left:waiter.
--   guest must own the bill (p_consumer_id); waiter must be its place
--   (p_place_id); the timer only past the deadline. Answers:
--   ended    this call ended it (the EF tells the guest and logs)
--   already  it had ended; ended_by / left_by say how
--   release  an accepted bill whose attempt is live: the EF releases it, then
--            calls again to write who ended it
--   paid · confirming · live · forbidden · gone   refusals
create or replace function public.pay_bill_end(
  p_bill_id uuid, p_by text, p_place_id uuid default null, p_consumer_id uuid default null,
  p_now timestamptz default now())
 returns jsonb
 language plpgsql
 security definer
 set search_path to 'public'
as $function$
declare
  b public.pay_bills;
  a public.guest_pay_attempts;
  v_ended text;
  v_left text;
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

  perform public.pay_guest_lock(b.consumer_id);
  select * into b from public.pay_bills where id = p_bill_id for update;

  if b.ended_by is not null or b.left_by is not null then
    return jsonb_build_object('ok', true, 'outcome', 'already', 'ended_by', b.ended_by, 'left_by', b.left_by);
  end if;

  if b.status = 'accepted' then
    select * into a from public.guest_pay_attempts where id = b.attempt_id for update;
    if a.status = 'closed' then return jsonb_build_object('ok', false, 'code', 'paid', 'tab_id', a.tab_id); end if;
    if a.status <> 'released' and a.charging_at is not null then
      return jsonb_build_object('ok', false, 'code', 'confirming');
    end if;
    if p_by = 'timer' and b.deadline_at > p_now then return jsonb_build_object('ok', false, 'code', 'live'); end if;
    if a.status <> 'released' then
      return jsonb_build_object('ok', true, 'outcome', 'release', 'attempt_id', a.id);
    end if;
    update public.pay_bills set ended_by = v_ended, left_by = coalesce(v_left, left_by), updated_at = p_now,
           received_version = null, received_at = null, received_key_hash = null, received_waiter_id = null
     where id = b.id;
    return jsonb_build_object('ok', true, 'outcome', 'ended', 'ended_by', v_ended, 'left_by', v_left, 'status_before', 'accepted');
  end if;

  if b.status in ('cancelled', 'expired') then
    return jsonb_build_object('ok', true, 'outcome', 'already', 'ended_by', b.ended_by, 'left_by', b.left_by);
  end if;
  if p_by = 'timer' and b.deadline_at > p_now then return jsonb_build_object('ok', false, 'code', 'live'); end if;
  -- took_cents stays: "You took $X, give it back" on the waiter's screen.
  update public.pay_bills set status = 'cancelled', ended_by = v_ended, left_by = v_left, updated_at = p_now,
         received_version = null, received_at = null, received_key_hash = null, received_waiter_id = null
   where id = b.id;
  return jsonb_build_object('ok', true, 'outcome', 'ended', 'ended_by', v_ended, 'left_by', v_left, 'status_before', b.status);
end;
$function$;
revoke all on function public.pay_bill_end(uuid, text, uuid, uuid, timestamptz) from public, anon, authenticated;
grant execute on function public.pay_bill_end(uuid, text, uuid, uuid, timestamptz) to service_role;

-- ── 8. Who is still there, and whether the clock ran out ────────────────────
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
  other_at := coalesce(case when p_side = 'guest' then b.waiter_seen_at else b.guest_seen_at end, b.updated_at);
  if other_at < p_now - make_interval(secs => p_gone_seconds) then
    return jsonb_build_object('ok', true, 'left', case when p_side = 'guest' then 'waiter' else 'guest' end,
      'deadline_passed', false, 'status', b.status, 'attempt_id', b.attempt_id);
  end if;
  return jsonb_build_object('ok', true, 'left', null, 'deadline_passed', false);
end;
$function$;
revoke all on function public.pay_bill_seen(uuid, text, integer, timestamptz) from public, anon, authenticated;
grant execute on function public.pay_bill_seen(uuid, text, integer, timestamptz) to service_role;

comment on table public.consumer_notifications is
  'Me › Notifications. Kinds: reservation | booking (a reservation update; payload place_name / place_photo_url, MESITA-942, MESITA-2091), credit_ready (Pending credit turned Available; payload key, place_id, place_name, place_photo_url, amount_cents, currency, ready_at; MESITA-3293) and ticket_ended (a visit ticket that ended unpaid; payload key = bill id, place_id, place_name, place_photo_url, ended = waiter | timer | left, left = guest | waiter (when ended = left), amount_cents, currency; MESITA-5230, MESITA-5236). EF-only (RLS, no policies). Client roles: no privileges.';
