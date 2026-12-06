-- MESITA-6202 (Super Audit) — a private guest's photo stays hidden from
-- places, an ended bill always tells the guest, an expired bill never 500s,
-- and the guest's verification cap cannot be raced across places.
--
--   place_guest_face          avatar_url and the instagram mark only when
--                             place_like_shown(c): the guest is not deleted
--                             and not private, the guard place_recent_likers
--                             uses (P3-db-security-37). Every business reader
--                             (Monitor, tickets, customers) calls it.
--   pay_bill_cash_receive     an accepted bill whose clock ran out and whose
--                             payment is not going through is refused 'ended',
--                             as pay_bill_receive does; and a hold the settle
--                             cron already released answers 'expired' instead
--                             of raising (P2-be-money-9). The refused call
--                             writes nothing: pay_bill_pay sets charging_at
--                             itself, in the update that pays.
--   pay_bill_accept           answers the ids of the older expired bills it
--                             ended ('ended_ids', also on too_many_open), so
--                             guest-bill.ts writes each one's ticket_ended
--                             notice through the path endTicket uses
--                             (P3-be-money-18).
--   place_take_verification_send  takes pg_advisory_xact_lock on the guest
--                             before the place lock, before counting, so the
--                             5-per-24h guest cap holds across places
--                             (P3-db-security-15). Order is always guest then
--                             place; nothing takes them the other way.
--
-- Additive and idempotent: create or replace with the same signatures; the
-- answers only gain a key. Rollback: recreate each from its previous
-- migration (place_guest_face 20261204160000, pay_bill_accept and
-- pay_bill_cash_receive 20261204130000, place_take_verification_send
-- 20261205000000).

-- ━━━ 1 ━━━ place_guest_face ━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━

create or replace function public.place_guest_face(p_consumer_id uuid)
returns jsonb
language sql
stable security definer
set search_path to 'public'
as $function$
  select case when c.id is null then null else jsonb_build_object(
           'avatar_url', case when public.place_like_shown(c) then c.avatar_url end,
           'instagram', public.place_like_shown(c)
                        and i.instagram_handle is not null
                        and i.instagram_verified_at is not null) end
    from (select 1) one
    left join public.consumers c on c.id = p_consumer_id
    left join public.consumer_instagram i on i.consumer_id = c.id
$function$;

-- ━━━ 2 ━━━ pay_bill_cash_receive ━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━

create or replace function public.pay_bill_cash_receive(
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
  -- The clock ran out and no payment is going through (the settle cron may
  -- already have released the hold): the same refusal pay_bill_receive gives.
  if b.charging_at is null and (b.ended_by is not null or b.left_by is not null or b.deadline_at <= p_now) then
    return jsonb_build_object('ok', false, 'code', 'ended');
  end if;
  if p_amount_cents is distinct from b.cash_cents then
    return jsonb_build_object('ok', false, 'code', 'amount_changed', 'cash_cents', b.cash_cents);
  end if;
  r := public.pay_bill_pay(b.id, p_now);
  if (r->>'ok')::boolean is not true then
    -- A hold released under us is an expired bill, not a failure.
    if r->>'code' = 'released' then return jsonb_build_object('ok', false, 'code', 'expired'); end if;
    raise exception 'cash_receive_pay:%', r->>'code';
  end if;
  return jsonb_build_object('ok', true, 'outcome', 'received', 'tab_id', b.id, 'status', 'paid');
end $$;

-- ━━━ 3 ━━━ pay_bill_accept ━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━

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
  v_ended uuid[] := '{}';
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
      r := public.pay_bill_end(v_other, 'timer', null, null, p_now);
      if r->>'outcome' = 'ended' then v_ended := v_ended || v_other; end if;
    end if;
  end loop;
  if exists (select 1 from public.pay_bills
              where consumer_id = b.consumer_id and livemode = b.livemode and status = 'accepted' and id <> b.id) then
    return jsonb_build_object('ok', false, 'code', 'too_many_open', 'ended_ids', to_jsonb(v_ended));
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
    return jsonb_build_object('ok', true, 'outcome', 'accepted', 'attempt_id', b.id, 'status', 'closed', 'tab_id', b.id,
      'ended_ids', to_jsonb(v_ended));
  end if;
  return jsonb_build_object('ok', true, 'outcome', 'accepted', 'attempt_id', b.id,
    'status', case when v_tender = 'cash' then 'due' else 'opening' end, 'tab_id', null,
    'ended_ids', to_jsonb(v_ended));
end $$;

-- ━━━ 4 ━━━ place_take_verification_send ━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━

create or replace function public.place_take_verification_send(p_place_id uuid, p_consumer_id uuid, p_channel text)
returns jsonb
language plpgsql
security definer
set search_path = public
as $function$
declare
  v_place integer;
  v_guest integer;
begin
  -- The guest first, then the place (always this order): two sends for one
  -- guest at two places meet here and count one after the other.
  perform pg_advisory_xact_lock(hashtext('place_verification_guest:' || p_consumer_id::text));
  perform pg_advisory_xact_lock(hashtext('place_verification:' || p_place_id::text));
  select count(*) into v_place from public.place_verification_sends
   where place_id = p_place_id and sent_at > now() - interval '24 hours';
  if v_place >= 3 then
    return jsonb_build_object('ok', false, 'code', 'place_limit');
  end if;
  select count(*) into v_guest from public.place_verification_sends
   where consumer_id = p_consumer_id and sent_at > now() - interval '24 hours';
  if v_guest >= 5 then
    return jsonb_build_object('ok', false, 'code', 'guest_limit');
  end if;
  insert into public.place_verification_sends (place_id, consumer_id, channel)
  values (p_place_id, p_consumer_id, p_channel);
  return jsonb_build_object('ok', true, 'code', 'ok');
end;
$function$;
