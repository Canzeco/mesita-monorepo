-- MESITA-7131: the guest's Refund ticket, from the locked card to the money
-- in their bank. One commerce_refunds row per guest per ended account
-- (20270202200000) is the ticket; where it stands is worked out when it is
-- read and never stored.
--
--   internal.commerce_refund_sent  whether a refund's payout carries its money
--   commerce_refund_facts          what a refund's state is worked out from;
--                                  the guest's tickets and the staff list
--   refund_payout_open             opens the one payout of one refund
--   internal.refund_notice         writes one Me › Notifications row, once
--   three triggers                 the restaurant paid; the money was paid or
--                                  came back; the bank account changed
--
-- Two rules of 20270202200000 and 20270203200000 change. They read a refund
-- with any payout as sent. A payout that failed, came back or was canceled
-- carries nothing: the guest is still owed, so that refund follows the guest's
-- credit again while the place has not paid. One on its way or paid keeps its
-- amount, whatever moves later.
--
-- EF-only, additive. Nothing is paid while the `global_payouts` flag is off.
--
-- Rollback: drop the three triggers and the functions above, then re-run
--           commerce_refunds_guard and commerce_account_debt_sync of
--           20270203200000 and the kind check of 20270203400000.

-- ── 1. Sent ────────────────────────────────────────────────────────────────

create or replace function internal.commerce_refund_sent(p_payout_id uuid)
 returns boolean
 language sql
 stable
 set search_path to 'pg_catalog', 'public', 'pg_temp'
as $function$
  select exists (select 1 from public.payouts p where p.id = p_payout_id and p.status in ('sending', 'posted'));
$function$;
revoke all on function internal.commerce_refund_sent(uuid) from public, anon, authenticated;

create or replace function internal.commerce_refunds_guard()
 returns trigger
 language plpgsql
 security definer
 set search_path to 'pg_catalog', 'public', 'pg_temp'
as $function$
begin
  if tg_op = 'UPDATE' then
    if (new.id, new.commerce_account_id, new.consumer_id, new.currency, new.livemode, new.created_at)
       is distinct from (old.id, old.commerce_account_id, old.consumer_id, old.currency, old.livemode, old.created_at) then
      raise exception 'a refund''s account, guest and currency never change' using errcode = 'check_violation';
    end if;
    -- MESITA-7131: the payout that carries the money is never swapped.
    if new.payout_id is distinct from old.payout_id and internal.commerce_refund_sent(old.payout_id) then
      raise exception 'a refund on its way keeps its payout' using errcode = 'check_violation';
    end if;
    if new.amount_cents = old.amount_cents then
      return new;
    end if;
    if internal.commerce_refund_sent(old.payout_id) then
      raise exception 'a refund already sent keeps its amount' using errcode = 'check_violation';
    end if;
  end if;
  if exists (select 1 from public.commerce_accounts a
              where a.id = new.commerce_account_id and a.status in ('clearing', 'settled')) then
    raise exception 'the place already paid: its refunds are fixed' using errcode = 'check_violation';
  end if;
  return new;
end;
$function$;

comment on column public.commerce_refunds.payout_id is
  'The last payout that paid it. It carries the money only while that payout is sending or posted.';

create or replace function public.commerce_account_debt_sync(p_commerce_account_id uuid)
 returns jsonb
 language plpgsql
 security definer
 set search_path to 'pg_catalog', 'public', 'pg_temp'
as $function$
declare
  a public.commerce_accounts;
  v_sent bigint;
  v_now_owed bigint;
begin
  select * into a from public.commerce_accounts where id = p_commerce_account_id;
  if not found then
    return jsonb_build_object('ok', false, 'code', 'not_found');
  end if;
  perform pg_advisory_xact_lock(hashtextextended('wallet_purchase_cap:' || a.place_id::text, 0));
  select * into a from public.commerce_accounts where id = p_commerce_account_id for update;
  if a.status = 'open' then
    return jsonb_build_object('ok', false, 'code', 'open');
  end if;
  -- MESITA-7128, MESITA-7131: a refund on its way or paid counts at what was
  -- sent; one whose payout failed or came back follows the guest's credit.
  select coalesce(sum(r.amount_cents), 0) into v_sent
    from public.commerce_refunds r where r.commerce_account_id = a.id and internal.commerce_refund_sent(r.payout_id);
  select v_sent + coalesce(sum(c.amount_cents), 0) into v_now_owed
    from internal.commerce_account_credit(a.id, a.owed_currency, a.livemode) c
   where not exists (select 1 from public.commerce_refunds r
                      where r.commerce_account_id = a.id and internal.commerce_refund_sent(r.payout_id)
                        and r.consumer_id is not distinct from c.consumer_id);

  -- The place has paid: the refunds are what it paid for. A guest whose bank
  -- or Stripe gave money back after that is staff's to look at.
  if a.status in ('clearing', 'settled') then
    if v_now_owed <> a.owed_cents then
      perform public.wallet_note_finding('commerce_late_money', 'commerce_account', a.id,
        jsonb_build_object('place_id', a.place_id, 'currency', a.owed_currency,
                           'owed_cents', a.owed_cents, 'guests_credit_cents', v_now_owed));
    end if;
    return jsonb_build_object('ok', true, 'changed', false, 'status', a.status, 'owed_cents', a.owed_cents);
  end if;

  insert into public.commerce_refunds (commerce_account_id, consumer_id, amount_cents, currency, livemode)
  select a.id, c.consumer_id, c.amount_cents, a.owed_currency, a.livemode
    from internal.commerce_account_credit(a.id, a.owed_currency, a.livemode) c
  on conflict on constraint commerce_refunds_one_per_guest
     do update set amount_cents = excluded.amount_cents
     where public.commerce_refunds.amount_cents <> excluded.amount_cents
       and not internal.commerce_refund_sent(public.commerce_refunds.payout_id);
  update public.commerce_refunds r set amount_cents = 0
   where r.commerce_account_id = a.id and r.amount_cents > 0 and not internal.commerce_refund_sent(r.payout_id)
     and not exists (select 1 from internal.commerce_account_credit(a.id, a.owed_currency, a.livemode) c
                      where c.consumer_id is not distinct from r.consumer_id);

  if v_now_owed = a.owed_cents then
    return jsonb_build_object('ok', true, 'changed', false, 'status', a.status, 'owed_cents', a.owed_cents);
  end if;
  perform set_config('mesita.commerce_debt_sync', 'on', true);
  update public.commerce_accounts
     set owed_cents = v_now_owed,
         status = case when v_now_owed = 0 then 'settled' else status end,
         settled_at = case when v_now_owed = 0 then now() end
   where id = a.id
  returning * into a;
  perform set_config('mesita.commerce_debt_sync', '', true);
  raise log '[commerce-account] %', jsonb_build_object('commerce_account_id', a.id, 'owed_cents', a.owed_cents, 'status', a.status);
  return jsonb_build_object('ok', true, 'changed', true, 'status', a.status, 'owed_cents', a.owed_cents);
end;
$function$;
comment on function public.commerce_account_debt_sync(uuid) is
  'MESITA-7124: makes an ended account''s refunds, and the debt, what its guests hold now. Unpaid (payment_due, in_collection): a card refund or a lost dispute lowers that guest''s refund and the debt, a late charge raises both, and a debt that reaches 0 settles. Paid (clearing, settled): nothing changes and a commerce_late_money finding is noted. A refund whose payout is sending or posted keeps its amount (MESITA-7131). Runs by itself on every late ledger entry. Codes: not_found, open.';

-- ── 2. What a refund's state is worked out from ────────────────────────────

create or replace function public.commerce_refund_facts(
  p_livemode boolean,
  p_consumer_id uuid default null,
  p_refund_id uuid default null,
  p_limit integer default 500,
  p_offset integer default 0
)
 returns table (
   refund_id uuid,
   consumer_id uuid,
   commerce_account_id uuid,
   place_id uuid,
   amount_cents bigint,
   currency text,
   ended_at timestamptz,
   account_status text,
   place_paid_at timestamptz,
   available_on timestamptz,
   payee jsonb,
   payout jsonb
 )
 language sql
 stable
 set search_path to 'pg_catalog', 'public', 'pg_temp'
as $function$
  select r.id, r.consumer_id, r.commerce_account_id, a.place_id, r.amount_cents, r.currency,
         a.terminated_at, a.status, d.paid_at, d.available_on,
         case when y.id is not null then jsonb_build_object('ready', y.ready, 'stripe_payout_method_id', y.stripe_payout_method_id) end,
         case when p.id is not null then to_jsonb(p) end
    from public.commerce_refunds r
    join public.commerce_accounts a on a.id = r.commerce_account_id
    -- At most one counts: commerce_debt_payments_one_live.
    left join public.commerce_debt_payments d on d.commerce_account_id = a.id and d.status in ('clearing', 'settled')
    left join public.payees y on y.consumer_id = r.consumer_id and y.livemode = r.livemode
    left join public.payouts p on p.id = r.payout_id
   where r.livemode = p_livemode and r.amount_cents > 0
     and (p_consumer_id is null or r.consumer_id = p_consumer_id)
     and (p_refund_id is null or r.id = p_refund_id)
   order by a.terminated_at desc, r.id
   limit least(greatest(coalesce(p_limit, 500), 1), 1000) offset greatest(coalesce(p_offset, 0), 0);
$function$;
revoke all on function public.commerce_refund_facts(boolean, uuid, uuid, integer, integer) from public, anon, authenticated;
grant execute on function public.commerce_refund_facts(boolean, uuid, uuid, integer, integer) to service_role;
comment on function public.commerce_refund_facts(boolean, uuid, uuid, integer, integer) is
  'MESITA-7131: every refund above zero in one Stripe mode (of one guest, or one refund), with what its state is worked out from: its account''s status, the payment that counts, the guest''s payee and the last payout. The state is refundState (_shared/refunds/refund.ts), never stored. Newest end first. consumer_id null: the sender of an unclaimed gift is gone.';

-- ── 3. Opening the payout ──────────────────────────────────────────────────

-- Answers what payout_open answers, or without writing anything:
--   {"code": "gone"}         no such refund of this person in this mode, or
--                            nothing left to pay
--   {"code": "not_settled"}  the place's money is not in Mesita's hands
--   {"code": "changed"}      the amount or the currency is not the refund's
create or replace function public.refund_payout_open(
  p_request_id uuid,
  p_consumer_id uuid,
  p_livemode boolean,
  p_kind text,
  p_pays uuid[],
  p_amount_cents integer,
  p_currency text,
  p_pressed_by uuid
)
 returns jsonb
 language plpgsql
 security definer
 set search_path to 'pg_catalog', 'public', 'pg_temp'
as $function$
declare
  v_account uuid;
  v_status text;
  r public.commerce_refunds;
  v_answer jsonb;
begin
  if p_kind is distinct from 'refund' or coalesce(cardinality(p_pays), 0) <> 1 or p_pays[1] is null then
    raise exception 'refund_payout_open pays one refund' using errcode = '22023';
  end if;

  -- payout_open's lock, taken first: one person, one payout at a time.
  perform 1 from public.payees where consumer_id = p_consumer_id and livemode = p_livemode for update;

  -- A press that already opened one, or a refund a payout already holds:
  -- payout_open answers that payout.
  if exists (select 1 from public.payouts p where p.request_id = p_request_id)
     or exists (
       select 1 from public.payouts p
         join public.payees y on y.id = p.payee_id
        where y.consumer_id = p_consumer_id and p.livemode = p_livemode
          and p.kind = 'refund' and p.status <> 'canceled' and p.pays && p_pays
     ) then
    return public.payout_open(p_request_id, p_consumer_id, p_livemode, p_kind, p_pays, p_amount_cents, p_currency, p_pressed_by);
  end if;

  -- The account, then the refund: the order the debt's own functions take. A
  -- dispute of the restaurant that lands now waits, or is seen.
  select x.commerce_account_id into v_account from public.commerce_refunds x where x.id = p_pays[1];
  select a.status into v_status from public.commerce_accounts a where a.id = v_account for update;
  select * into r from public.commerce_refunds x
   where x.id = p_pays[1] and x.consumer_id = p_consumer_id and x.livemode = p_livemode for update;
  if not found or r.amount_cents <= 0 then
    return jsonb_build_object('code', 'gone');
  end if;
  if v_status is distinct from 'settled' then
    return jsonb_build_object('code', 'not_settled');
  end if;
  if r.amount_cents <> p_amount_cents::bigint or r.currency is distinct from p_currency then
    return jsonb_build_object('code', 'changed');
  end if;

  v_answer := public.payout_open(p_request_id, p_consumer_id, p_livemode, p_kind, p_pays, p_amount_cents, p_currency, p_pressed_by);
  if v_answer ->> 'result' = 'opened' then
    update public.commerce_refunds set payout_id = (v_answer -> 'payout' ->> 'id')::uuid where id = r.id;
  end if;
  return v_answer;
end;
$function$;
revoke all on function public.refund_payout_open(uuid, uuid, boolean, text, uuid[], integer, text, uuid) from public, anon, authenticated;
grant execute on function public.refund_payout_open(uuid, uuid, boolean, text, uuid[], integer, text, uuid) to service_role;
comment on function public.refund_payout_open(uuid, uuid, boolean, text, uuid[], integer, text, uuid) is
  'MESITA-7131: opens the one payout of one refund and links them, in one transaction. Only while the account is settled, for exactly the refund''s amount and currency, in its Stripe mode, to its guest. Otherwise payout_open''s arguments, answer and refusals. Codes of its own: gone, not_settled, changed. Sends nothing. Caller: payRefund (_shared/refunds/pay-refund.ts).';

-- ── 4. The notices ─────────────────────────────────────────────────────────

alter table public.consumer_notifications
  drop constraint if exists consumer_notifications_kind_check;
alter table public.consumer_notifications
  add constraint consumer_notifications_kind_check
  check (kind in ('reservation', 'booking', 'credit_ready', 'ticket_ended', 'credit_arrived', 'bill_paid',
                  'premier_renewal', 'premier_renewal_failed', 'premier_ended', 'premier_take_over',
                  'bid_ended', 'credit_locked', 'commerce_ended', 'guarantor_debt',
                  'refund_funded', 'refund_paid', 'refund_returned', 'bank_changed'));
create unique index consumer_notifications_refund_key
  on public.consumer_notifications (consumer_id, kind, (payload ->> 'key'))
  where kind in ('refund_funded', 'refund_paid', 'refund_returned', 'bank_changed');
comment on index public.consumer_notifications_refund_key is
  'MESITA-7131: each refund notice is told once: the restaurant paid (key: the refund), the money was paid or came back (key: the payout), the bank account changed (key: the payee and the moment).';

-- A notice never undoes the money it tells about. A closed account hears nothing.
create or replace function internal.refund_notice(p_kind text, p_refund_id uuid, p_key text)
 returns void
 language plpgsql
 security definer
 set search_path to 'pg_catalog', 'public', 'pg_temp'
as $function$
begin
  insert into public.consumer_notifications (consumer_id, kind, payload)
  select r.consumer_id, p_kind, jsonb_strip_nulls(jsonb_build_object(
           'key', p_key, 'refund_id', r.id, 'commerce_account_id', r.commerce_account_id, 'place_id', pl.id,
           'place_name', nullif(nullif(btrim(pl.name), ''), '(unnamed)'),
           'place_photo_url', nullif(pl.photos[1], ''),
           'amount_cents', r.amount_cents, 'currency', upper(r.currency), 'livemode', r.livemode))
    from public.commerce_refunds r
    join public.commerce_accounts a on a.id = r.commerce_account_id
    join public.places pl on pl.id = a.place_id
    join public.consumers c on c.id = r.consumer_id and c.deleted_at is null
   where r.id = p_refund_id and r.amount_cents > 0
  on conflict do nothing;
exception when others then
  raise warning 'refund_notice: % not written for %: %', p_kind, p_refund_id, sqlerrm;
end;
$function$;
revoke all on function internal.refund_notice(text, uuid, text) from public, anon, authenticated;

create or replace function internal.commerce_accounts_refund_notices()
 returns trigger
 language plpgsql
 security definer
 set search_path to 'pg_catalog', 'public', 'pg_temp'
as $function$
begin
  -- One already on its way or paid has nothing to hear about the restaurant.
  perform internal.refund_notice('refund_funded', r.id, r.id::text)
     from public.commerce_refunds r
    where r.commerce_account_id = new.id and r.consumer_id is not null and r.amount_cents > 0
      and not internal.commerce_refund_sent(r.payout_id);
  return null;
end;
$function$;
revoke all on function internal.commerce_accounts_refund_notices() from public, anon, authenticated;
create trigger commerce_accounts_refund_notices
  after update of status on public.commerce_accounts
  for each row
  when (old.status in ('payment_due', 'in_collection') and new.status in ('clearing', 'settled'))
  execute function internal.commerce_accounts_refund_notices();

create or replace function internal.payouts_refund_notices()
 returns trigger
 language plpgsql
 security definer
 set search_path to 'pg_catalog', 'public', 'pg_temp'
as $function$
begin
  perform internal.refund_notice(case when new.status = 'posted' then 'refund_paid' else 'refund_returned' end, r.id, new.id::text)
     from public.commerce_refunds r where r.payout_id = new.id;
  return null;
end;
$function$;
revoke all on function internal.payouts_refund_notices() from public, anon, authenticated;
-- needs_bank: the guest has something to fix. needs_staff after the money was
-- posted: they were told it was paid, and it was not.
create trigger payouts_refund_notices
  after update of status on public.payouts
  for each row
  when (new.kind = 'refund' and new.status is distinct from old.status
        and (new.status in ('posted', 'needs_bank') or (new.status = 'needs_staff' and old.status = 'posted')))
  execute function internal.payouts_refund_notices();

create or replace function internal.payees_bank_changed_notice()
 returns trigger
 language plpgsql
 security definer
 set search_path to 'pg_catalog', 'public', 'pg_temp'
as $function$
begin
  insert into public.consumer_notifications (consumer_id, kind, payload)
  select new.consumer_id, 'bank_changed', jsonb_build_object('key', new.id::text || ':' || new.bank_changed_at::text, 'livemode', new.livemode)
    from public.consumers c where c.id = new.consumer_id and c.deleted_at is null
  on conflict do nothing;
  return null;
exception when others then
  raise warning 'bank_changed notice not written for %: %', new.id, sqlerrm;
  return null;
end;
$function$;
revoke all on function internal.payees_bank_changed_notice() from public, anon, authenticated;
create trigger payees_bank_changed_notice
  after update of bank_changed_at on public.payees
  for each row
  when (new.bank_changed_at is not null and new.bank_changed_at is distinct from old.bank_changed_at)
  execute function internal.payees_bank_changed_notice();
