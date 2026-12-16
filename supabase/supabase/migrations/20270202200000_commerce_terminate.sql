-- MESITA-7124: a place's Commerce account is terminated. Ships dark behind
-- the `commerce_terminate` flag (feature_flags, off): commerce_account_terminate
-- answers not_available and writes nothing until Pato turns it on.
--
--   commerce_refunds             what each guest is owed when an account ends:
--                                one row per guest, the credit they held, the
--                                bonus included.
--   commerce_account_state       what a person confirms before ending one, and
--                                what it owes after: the read of both doors.
--   commerce_account_terminate   the end, in one transaction: bids out, gift
--                                links back to their sender, a refund per guest,
--                                the debt as their sum, every sale off.
--   commerce_account_debt_sync   the one rule for money that moves after the
--                                end: while the debt is unpaid, refunds and debt
--                                follow the guests' credit; once the place has
--                                paid, they are fixed and staff get a finding.
--
-- The sum of an ended account's refunds is its debt, checked at commit
-- (internal.commerce_refunds_whole).
--
-- Also: a place whose account ended keeps Mesita's two switches off until
-- staff open its next account (place_settings_closed_guard, commerce_account_open),
-- and a place that ever signed a Credit Account is never deleted (place_archive).
--
-- EF-only: RLS on, no policy, client roles hold nothing. Additive.
--
-- Rollback: drop function commerce_account_terminate, commerce_account_state,
--           commerce_account_debt_sync; drop table commerce_refunds (no rows
--           while the flag never was on); re-run commerce_accounts_guard,
--           commerce_account_open and place_archive of 20270202000000 and
--           place_settings_closed_guard of 20270126093400; put the kind check
--           back without 'credit_locked' and 'commerce_ended'.

-- ── 1. The refunds ─────────────────────────────────────────────────────────

create table public.commerce_refunds (
  id uuid primary key default gen_random_uuid(),
  commerce_account_id uuid not null references public.commerce_accounts (id) on delete restrict,
  -- Null only for credit no guest can be named for: a gift link whose sender
  -- no longer exists. Restrict: a guest with a refund is closed, never deleted
  -- (delete-history-free.ts HISTORY).
  consumer_id uuid references public.consumers (id) on delete restrict,
  amount_cents bigint not null check (amount_cents >= 0),
  currency text not null check (currency ~ '^[a-z]{3}$'),
  livemode boolean not null,
  payout_id uuid unique references public.payouts (id) on delete restrict,
  created_at timestamptz not null default now(),
  constraint commerce_refunds_one_per_guest
    unique nulls not distinct (commerce_account_id, consumer_id, currency, livemode)
);
create index commerce_refunds_consumer_idx on public.commerce_refunds (consumer_id, livemode);
alter table public.commerce_refunds enable row level security;
revoke all on table public.commerce_refunds from public, anon, authenticated;
grant select, insert, update on table public.commerce_refunds to service_role;
comment on table public.commerce_refunds is
  'MESITA-7124: what each guest is owed from a Commerce account that ended, one row per guest, at face value with the bonus included. Their sum is the account''s owed_cents. Its status is computed from the account and the payout, never stored. EF-only.';
comment on column public.commerce_refunds.consumer_id is
  'Null: credit on a gift link whose sender no longer exists. The place still owes it.';
comment on column public.commerce_refunds.amount_cents is
  'Follows the guest''s credit while the debt is unpaid (commerce_account_debt_sync), then fixed. 0: their bank or Stripe already gave it all back.';
comment on column public.commerce_refunds.payout_id is
  'The payout that pays it. Null: not sent.';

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
    if new.amount_cents = old.amount_cents then
      return new;
    end if;
  end if;
  if exists (select 1 from public.commerce_accounts a
              where a.id = new.commerce_account_id and a.status in ('clearing', 'settled')) then
    raise exception 'the place already paid: its refunds are fixed' using errcode = 'check_violation';
  end if;
  return new;
end;
$function$;
revoke all on function internal.commerce_refunds_guard() from public, anon, authenticated;
create trigger commerce_refunds_guard
  before insert or update on public.commerce_refunds
  for each row execute function internal.commerce_refunds_guard();
create trigger commerce_refunds_refuse_delete
  before delete on public.commerce_refunds
  for each row execute function internal.signed_agreements_refuse_delete();
create trigger commerce_refunds_refuse_truncate
  before truncate on public.commerce_refunds
  for each statement execute function internal.signed_agreements_refuse_delete();

-- The refunds of an account sum to what its place owes. At commit, so the two
-- are written in any order.
create or replace function internal.commerce_refunds_whole()
 returns trigger
 language plpgsql
 security definer
 set search_path to 'pg_catalog', 'public', 'pg_temp'
as $function$
declare
  a public.commerce_accounts;
  v_sum bigint;
begin
  if tg_table_name = 'commerce_refunds' then
    select * into a from public.commerce_accounts where id = new.commerce_account_id;
  else
    select * into a from public.commerce_accounts where id = new.id;
  end if;
  if a.id is null then
    return null;
  end if;
  select coalesce(sum(r.amount_cents), 0) into v_sum from public.commerce_refunds r where r.commerce_account_id = a.id;
  if v_sum <> coalesce(a.owed_cents, 0)
     or exists (select 1 from public.commerce_refunds r where r.commerce_account_id = a.id
                 and (a.status = 'open' or r.currency <> a.owed_currency or r.livemode <> a.livemode)) then
    raise exception 'commerce_refunds_whole: account % owes % and its refunds sum to %', a.id, a.owed_cents, v_sum
      using errcode = 'check_violation';
  end if;
  return null;
end;
$function$;
revoke all on function internal.commerce_refunds_whole() from public, anon, authenticated;
create constraint trigger commerce_refunds_whole
  after insert or update on public.commerce_refunds
  deferrable initially deferred
  for each row execute function internal.commerce_refunds_whole();
create constraint trigger commerce_accounts_refunds_whole
  after update of status, owed_cents, owed_currency, livemode on public.commerce_accounts
  deferrable initially deferred
  for each row execute function internal.commerce_refunds_whole();

-- ── 2. The debt may follow the ledger while it is unpaid ───────────────────

create or replace function internal.commerce_accounts_guard()
 returns trigger
 language plpgsql
 security definer
 set search_path to 'pg_catalog', 'public', 'pg_temp'
as $function$
declare
  v_last record;
begin
  if tg_op = 'INSERT' then
    if new.status <> 'open' then
      raise exception 'a Commerce account is born open' using errcode = 'check_violation';
    end if;
    select a.number, a.status into v_last from public.commerce_accounts a
     where a.place_id = new.place_id order by a.number desc limit 1;
    if found and v_last.status <> 'settled' then
      raise exception 'commerce_account_not_settled: a new Commerce account needs the last one settled (it is %)', v_last.status
        using errcode = 'check_violation';
    end if;
    if new.number <> coalesce(v_last.number, 0) + 1 then
      raise exception 'a place''s Commerce accounts are numbered in order' using errcode = 'check_violation';
    end if;
    return new;
  end if;
  if (new.id, new.place_id, new.number, new.opened_at, new.opened_by)
     is distinct from (old.id, old.place_id, old.number, old.opened_at, old.opened_by) then
    raise exception 'a Commerce account''s place, number and opening never change' using errcode = 'check_violation';
  end if;
  if old.terminated_at is not null
     and (new.terminated_at, new.terminated_by, new.terminated_role, new.terminated_note, new.livemode, new.owed_currency)
         is distinct from
         (old.terminated_at, old.terminated_by, old.terminated_role, old.terminated_note, old.livemode, old.owed_currency) then
    raise exception 'a Commerce account''s termination is written once' using errcode = 'check_violation';
  end if;
  -- MESITA-7124: the debt moves only while it is unpaid, and only through
  -- commerce_account_debt_sync.
  if old.terminated_at is not null and new.owed_cents is distinct from old.owed_cents
     and not (old.status in ('payment_due', 'in_collection')
              and coalesce(current_setting('mesita.commerce_debt_sync', true), '') = 'on') then
    raise exception 'what a Commerce account owes changes only through commerce_account_debt_sync, while it is unpaid'
      using errcode = 'check_violation';
  end if;
  if old.settled_at is not null and new.settled_at is distinct from old.settled_at then
    raise exception 'a Commerce account is settled once' using errcode = 'check_violation';
  end if;
  if new.status <> old.status and (old.status, new.status) not in (
       ('open', 'payment_due'), ('open', 'settled'),
       ('payment_due', 'in_collection'), ('in_collection', 'payment_due'),
       ('payment_due', 'clearing'), ('in_collection', 'clearing'),
       ('clearing', 'settled'), ('clearing', 'payment_due'))
     -- MESITA-7124: the guests' banks gave it all back, so nothing is owed.
     and not (new.status = 'settled' and old.status in ('payment_due', 'in_collection') and new.owed_cents = 0) then
    raise exception 'a Commerce account never goes from % to %', old.status, new.status using errcode = 'check_violation';
  end if;
  return new;
end;
$function$;


-- ── 3. What each guest is owed ─────────────────────────────────────────────

create or replace function internal.commerce_account_credit(p_commerce_account_id uuid, p_currency text, p_livemode boolean)
 returns table(consumer_id uuid, amount_cents bigint)
 language sql
 stable
 security definer
 set search_path to 'pg_catalog', 'public', 'pg_temp'
as $function$
  with held as (
    -- Every entry: a bonus that has not landed yet counts, and so does credit
    -- a dispute is holding (a hold is not an entry).
    select e.consumer_id, e.amount_cents::bigint as ledger, 0::bigint as gifts
      from public.wallet_entries e
     where e.commerce_account_id = p_commerce_account_id and e.currency = p_currency and e.livemode = p_livemode
    union all
    select g.sender_id, 0, g.amount_cents
      from public.wallet_gifts g
     where g.commerce_account_id = p_commerce_account_id and g.currency = p_currency and g.livemode = p_livemode
       and g.status = 'open'
  ),
  -- What a card refund could not take back, because the guest had sent the
  -- credit away: a gift that comes back pays it first (wallet_take_back_gift).
  short as (
    select p.consumer_id, sum(p.uncovered_cents)::bigint as cents
      from public.wallet_purchases p
     where p.commerce_account_id = p_commerce_account_id and p.currency = p_currency and p.livemode = p_livemode
       and p.uncovered_cents > 0 and p.consumer_id is not null
     group by p.consumer_id
  ),
  guest as (
    select h.consumer_id,
           case when h.consumer_id is null
                then greatest(sum(h.ledger), 0) + sum(h.gifts)
                else sum(h.ledger) + sum(h.gifts) - least(sum(h.gifts), coalesce(max(s.cents), 0))
           end::bigint as cents
      from held h
      left join short s on s.consumer_id = h.consumer_id
     group by h.consumer_id
  )
  -- A guest below zero is owed nothing, and takes nothing from another's.
  select g.consumer_id, g.cents from guest g where g.cents > 0;
$function$;
revoke all on function internal.commerce_account_credit(uuid, text, boolean) from public, anon, authenticated;
comment on function internal.commerce_account_credit(uuid, text, boolean) is
  'MESITA-7124: the credit each guest is owed in one Commerce account, at face value: their ledger (a pending bonus included) and their open gift links, less what a returned link pays back first. A null guest is a link whose sender no longer exists. The one sum behind the confirmed amount, the refunds and the debt.';

-- Money that is moving right now, by cause, or null. An end waits for it.
create or replace function internal.commerce_account_in_flight(p_commerce_account_id uuid, p_place_id uuid, p_livemode boolean)
 returns text
 language sql
 stable
 security definer
 set search_path to 'pg_catalog', 'public', 'pg_temp'
as $function$
  select case
    when exists (select 1 from public.wallet_bids b
                  where b.accepted_place_id = p_place_id and b.livemode = p_livemode and b.status = 'accepting')
      then 'bid_in_flight'
    when exists (select 1 from public.wallet_purchases p
                  where p.commerce_account_id = p_commerce_account_id and p.livemode = p_livemode
                    and (p.status in ('opening', 'open') or (p.status = 'needs_review' and p.paid_at is null)))
      then 'purchase_in_flight'
    when exists (select 1 from public.pay_bills b
                  where b.place_id = p_place_id and b.livemode = p_livemode and b.status = 'accepted')
      or exists (select 1 from public.wallet_payments w
                  where w.commerce_account_id = p_commerce_account_id and w.livemode = p_livemode
                    and w.status in ('opening', 'open') and w.paid_at is null)
      then 'bill_in_flight'
  end;
$function$;
revoke all on function internal.commerce_account_in_flight(uuid, uuid, boolean) from public, anon, authenticated;

-- ── 4. The read ────────────────────────────────────────────────────────────

create or replace function public.commerce_account_state(p_place_id uuid, p_livemode boolean)
 returns jsonb
 language plpgsql
 stable
 security definer
 set search_path to 'pg_catalog', 'public', 'pg_temp'
as $function$
declare
  v_place public.places%rowtype;
  a public.commerce_accounts;
  v_currency text;
  v_owed bigint;
  v_guests integer;
begin
  if p_place_id is null or p_livemode is null then
    return jsonb_build_object('ok', false, 'code', 'bad_request');
  end if;
  select * into v_place from public.places where id = p_place_id;
  if not found then
    return jsonb_build_object('ok', false, 'code', 'not_found');
  end if;
  select * into a from public.commerce_accounts where place_id = p_place_id order by number desc limit 1;
  if not found then
    return jsonb_build_object('ok', false, 'code', 'no_account');
  end if;
  if a.status = 'open' then
    v_currency := lower(v_place.currency);
    select coalesce(sum(c.amount_cents), 0), count(c.consumer_id) into v_owed, v_guests
      from internal.commerce_account_credit(a.id, v_currency, p_livemode) c;
  else
    v_currency := a.owed_currency;
    v_owed := a.owed_cents;
    select count(r.consumer_id) into v_guests from public.commerce_refunds r
     where r.commerce_account_id = a.id and r.amount_cents > 0;
  end if;
  return jsonb_build_object(
    'ok', true,
    'place_id', p_place_id,
    'place_name', v_place.name,
    'commerce_account_id', a.id,
    'number', a.number,
    'status', a.status,
    'livemode', coalesce(a.livemode, p_livemode),
    'currency', v_currency,
    'owed_cents', v_owed,
    'guests', v_guests,
    'signed', exists (select 1 from public.loyalty_cards_contracts c where c.commerce_account_id = a.id),
    'terminated_at', a.terminated_at,
    'terminated_role', a.terminated_role,
    'terminated_note', a.terminated_note,
    'settled_at', a.settled_at)
    || case when a.status <> 'open' then '{}'::jsonb else jsonb_build_object(
      'in_flight', internal.commerce_account_in_flight(a.id, p_place_id, p_livemode),
      'gifts', (select count(*) from public.wallet_gifts g
                 where g.commerce_account_id = a.id and g.livemode = p_livemode and g.status = 'open'),
      'bids', (select count(*) from public.wallet_bid_places k join public.wallet_bids b on b.id = k.bid_id
                where k.place_id = p_place_id and b.livemode = p_livemode and b.status = 'live' and b.expires_at > now()))
    end;
end;
$function$;
revoke all on function public.commerce_account_state(uuid, boolean) from public, anon, authenticated;
grant execute on function public.commerce_account_state(uuid, boolean) to service_role;
comment on function public.commerce_account_state(uuid, boolean) is
  'MESITA-7124: a place''s last Commerce account: its status, what it owes or would owe if it ended now, how many guests hold it, the open gift links and live bids an end would close, and the money in flight that makes an end wait. Codes: bad_request, not_found, no_account. Writes nothing.';

-- ── 5. Money that moves after the end ──────────────────────────────────────

create or replace function public.commerce_account_debt_sync(p_commerce_account_id uuid)
 returns jsonb
 language plpgsql
 security definer
 set search_path to 'pg_catalog', 'public', 'pg_temp'
as $function$
declare
  a public.commerce_accounts;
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
  select coalesce(sum(c.amount_cents), 0) into v_now_owed
    from internal.commerce_account_credit(a.id, a.owed_currency, a.livemode) c;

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
     where public.commerce_refunds.amount_cents <> excluded.amount_cents;
  update public.commerce_refunds r set amount_cents = 0
   where r.commerce_account_id = a.id and r.amount_cents > 0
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
revoke all on function public.commerce_account_debt_sync(uuid) from public, anon, authenticated;
grant execute on function public.commerce_account_debt_sync(uuid) to service_role;
comment on function public.commerce_account_debt_sync(uuid) is
  'MESITA-7124: makes an ended account''s refunds, and the debt, what its guests hold now. Unpaid (payment_due, in_collection): a card refund or a lost dispute lowers that guest''s refund and the debt, a late charge raises both, and a debt that reaches 0 settles. Paid (clearing, settled): nothing changes and a commerce_late_money finding is noted. Runs by itself on every late ledger entry. Codes: not_found, open.';

create or replace function internal.wallet_entries_late_money()
 returns trigger
 language plpgsql
 security definer
 set search_path to 'pg_catalog', 'public', 'pg_temp'
as $function$
begin
  if exists (select 1 from public.commerce_accounts a where a.id = new.commerce_account_id and a.status <> 'open') then
    perform public.commerce_account_debt_sync(new.commerce_account_id);
  end if;
  return null;
end;
$function$;
revoke all on function internal.wallet_entries_late_money() from public, anon, authenticated;
create trigger wallet_entries_late_money
  after insert on public.wallet_entries
  for each row execute function internal.wallet_entries_late_money();

-- ── 6. The notices ─────────────────────────────────────────────────────────

alter table public.consumer_notifications
  drop constraint if exists consumer_notifications_kind_check;
alter table public.consumer_notifications
  add constraint consumer_notifications_kind_check
  check (kind in ('reservation', 'booking', 'credit_ready', 'ticket_ended', 'credit_arrived', 'bill_paid',
                  'premier_renewal', 'premier_renewal_failed', 'premier_ended', 'premier_take_over',
                  'bid_ended', 'credit_locked', 'commerce_ended'));

-- ── 7. The end ─────────────────────────────────────────────────────────────

create or replace function public.commerce_account_terminate(
  p_place_id uuid,
  p_commerce_account_id uuid,
  p_expected_cents bigint,
  p_livemode boolean,
  p_by uuid,
  p_role text,
  p_note text default null
)
 returns jsonb
 language plpgsql
 security definer
 set search_path to 'pg_catalog', 'public', 'pg_temp'
as $function$
declare
  v_note text := nullif(btrim(coalesce(p_note, '')), '');
  v_now timestamptz := now();
  v_place public.places%rowtype;
  a public.commerce_accounts;
  v_currency text;
  v_owed bigint;
  v_flight text;
  v_gifts integer := 0;
  v_bids integer := 0;
  v_notices jsonb := '[]'::jsonb;
  r record;
begin
  if p_place_id is null or p_commerce_account_id is null or p_livemode is null or p_by is null
     or p_expected_cents is null or p_role is null or p_role not in ('owner', 'staff') then
    return jsonb_build_object('ok', false, 'code', 'bad_request');
  end if;
  if length(v_note) > 500 or (p_role = 'staff' and v_note is null) then
    return jsonb_build_object('ok', false, 'code', 'note_required');
  end if;
  if not coalesce((select (c.feature_flags -> 'commerce_terminate') = 'true'::jsonb from public.app_config c where c.id = 1), false) then
    return jsonb_build_object('ok', false, 'code', 'not_available');
  end if;

  -- The order every other door takes its locks in: the place's verification
  -- lock (a handover, a signature); then each gift, the purchase it may pay
  -- back and its sender's wallet; each bid; then the place's money lock (a
  -- sale, a close) and its row.
  perform pg_advisory_xact_lock(hashtext('place_verification:' || p_place_id::text));
  perform 1 from public.wallet_gifts g
    where g.commerce_account_id = p_commerce_account_id and g.status = 'open' order by g.id for update;
  perform 1 from public.wallet_purchases p
    where p.commerce_account_id = p_commerce_account_id and p.uncovered_cents > 0 order by p.id for update;
  for r in
    select distinct g.sender_id from public.wallet_gifts g
     where g.commerce_account_id = p_commerce_account_id and g.status = 'open' and g.sender_id is not null
     order by g.sender_id
  loop
    perform public.wallet_lock(r.sender_id, p_place_id);
  end loop;
  perform 1 from public.wallet_bids b
    where b.status in ('live', 'accepting')
      and exists (select 1 from public.wallet_bid_places k where k.bid_id = b.id and k.place_id = p_place_id)
    order by b.id for update;
  perform pg_advisory_xact_lock(hashtextextended('wallet_purchase_cap:' || p_place_id::text, 0));
  select * into v_place from public.places where id = p_place_id for no key update;
  if not found then
    return jsonb_build_object('ok', false, 'code', 'not_found');
  end if;
  if p_role = 'owner' and internal.place_owner(p_place_id) is distinct from p_by then
    return jsonb_build_object('ok', false, 'code', 'owner_only');
  end if;
  select * into a from public.commerce_accounts where id = p_commerce_account_id and place_id = p_place_id for update;
  if not found then
    return jsonb_build_object('ok', false, 'code', 'no_account');
  end if;
  -- Ended already: the same answer, and nothing written.
  if a.status <> 'open' then
    return jsonb_build_object('ok', true, 'already', true, 'commerce_account_id', a.id, 'number', a.number,
      'status', a.status, 'owed_cents', a.owed_cents, 'currency', a.owed_currency, 'terminated_at', a.terminated_at,
      'notices', '[]'::jsonb);
  end if;

  v_flight := internal.commerce_account_in_flight(a.id, p_place_id, p_livemode);
  if v_flight is not null then
    return jsonb_build_object('ok', false, 'code', v_flight);
  end if;
  v_currency := lower(v_place.currency);
  select coalesce(sum(c.amount_cents), 0) into v_owed
    from internal.commerce_account_credit(a.id, v_currency, p_livemode) c;
  if v_owed = 0 and not exists (select 1 from public.loyalty_cards_contracts c where c.commerce_account_id = a.id) then
    return jsonb_build_object('ok', false, 'code', 'not_signed');
  end if;
  -- One debt, one currency: credit in another one would be left out of it.
  if exists (select 1 from public.wallet_entries e
              where e.commerce_account_id = a.id and e.livemode = p_livemode and e.currency <> v_currency
              group by e.currency having sum(e.amount_cents) > 0) then
    return jsonb_build_object('ok', false, 'code', 'other_currency');
  end if;
  if v_owed <> p_expected_cents then
    return jsonb_build_object('ok', false, 'code', 'amount_changed', 'owed_cents', v_owed, 'currency', v_currency);
  end if;

  -- Bids: out of every live one; one sent to nobody else ends now, unaccepted,
  -- and its guest hears so (wallet_bids_ended_notice). No card was charged.
  for r in
    select b.id, b.consumer_id from public.wallet_bids b
      join public.wallet_bid_places k on k.bid_id = b.id and k.place_id = p_place_id
     where b.status = 'live' order by b.id
  loop
    v_bids := v_bids + 1;
    if exists (select 1 from public.wallet_bid_places k where k.bid_id = r.id and k.place_id <> p_place_id) then
      delete from public.wallet_bid_places where bid_id = r.id and place_id = p_place_id;
    else
      update public.wallet_bids set status = 'expired', ended_at = v_now, updated_at = v_now where id = r.id;
    end if;
  end loop;

  -- Gift links: back to who sent them. One whose sender no longer exists stays
  -- as it is, unclaimable, and its amount stays in the debt.
  for r in
    select g.id, g.sender_id from public.wallet_gifts g
     where g.commerce_account_id = a.id and g.status = 'open' and g.sender_id is not null order by g.id
  loop
    if public.wallet_take_back_gift(r.id, r.sender_id) ->> 'outcome' is distinct from 'taken_back' then
      raise exception 'commerce_account_terminate: gift % did not come back', r.id;
    end if;
    v_gifts := v_gifts + 1;
  end loop;

  insert into public.commerce_refunds (commerce_account_id, consumer_id, amount_cents, currency, livemode)
  select a.id, c.consumer_id, c.amount_cents, v_currency, p_livemode
    from internal.commerce_account_credit(a.id, v_currency, p_livemode) c;
  -- The debt is the refunds' own sum, and the sum the person confirmed.
  if (select coalesce(sum(x.amount_cents), 0) from public.commerce_refunds x where x.commerce_account_id = a.id) <> v_owed then
    raise exception 'commerce_account_terminate: the refunds do not sum to %', v_owed;
  end if;

  update public.commerce_accounts
     set status = case when v_owed = 0 then 'settled' else 'payment_due' end,
         terminated_at = v_now, terminated_by = p_by, terminated_role = p_role, terminated_note = v_note,
         livemode = p_livemode, owed_cents = v_owed, owed_currency = v_currency,
         settled_at = case when v_owed = 0 then v_now end
   where id = a.id
  returning * into a;

  -- Its signature ends, and the owner's sales switches with it
  -- (loyalty_cards_contracts_end); a request still waiting is withdrawn.
  -- Mesita's two switches go off, so every door that sells, bids or opens a
  -- bill answers what it already answers for a place that is off; they stay
  -- off until staff open the next account.
  update public.loyalty_cards_contracts
     set ended_at = v_now, ended_by = p_by, end_reason = 'commerce_account_terminated'
   where commerce_account_id = a.id and ended_at is null;
  update public.place_credit_lines
     set status = 'withdrawn', decided_by = p_by, decided_at = v_now
   where commerce_account_id = a.id and status = 'pending';
  insert into public.place_settings (place_id, admin_vouchers_off, admin_pay_off,
                                     admin_offers_by, admin_offers_at, admin_offers_note)
  values (p_place_id, true, true, p_by, v_now, 'Commerce account ended')
  on conflict (place_id) do update
     set admin_vouchers_off = true, admin_pay_off = true,
         admin_offers_by = excluded.admin_offers_by,
         admin_offers_at = excluded.admin_offers_at,
         admin_offers_note = excluded.admin_offers_note;

  -- Each guest with a refund, and the place's owner and editors (not whoever
  -- just ended it). A notice never undoes the end.
  begin
    with told as (
      insert into public.consumer_notifications (consumer_id, kind, payload)
      select t.consumer_id, t.kind, jsonb_strip_nulls(jsonb_build_object(
               'key', t.key, 'commerce_account_id', a.id, 'place_id', p_place_id,
               'place_name', nullif(nullif(btrim(v_place.name), ''), '(unnamed)'),
               'place_photo_url', nullif(v_place.photos[1], ''),
               'amount_cents', t.amount_cents, 'currency', upper(v_currency), 'livemode', p_livemode))
        from (select x.consumer_id, 'credit_locked' as kind, x.id::text as key, x.amount_cents
                from public.commerce_refunds x where x.commerce_account_id = a.id
              union all
              select m.consumer_id, 'commerce_ended', a.id::text || ':' || m.consumer_id::text, a.owed_cents
                from public.place_members m
               where m.place_id = p_place_id and m.revoked_at is null and m.role in ('owner', 'editor')
                 and m.consumer_id <> p_by) t
        join public.consumers c on c.id = t.consumer_id and c.deleted_at is null
      returning id, consumer_id, kind, payload
    )
    select coalesce(jsonb_agg(jsonb_build_object('id', told.id, 'consumer_id', told.consumer_id,
                                                 'kind', told.kind, 'payload', told.payload)), '[]'::jsonb)
      into v_notices from told;
  exception when others then
    raise warning 'commerce_account_terminate: notices not written for %: %', a.id, sqlerrm;
    v_notices := '[]'::jsonb;
  end;

  raise log '[commerce-account] %', jsonb_build_object('place_id', p_place_id, 'ended', a.number, 'role', p_role, 'owed_cents', v_owed);
  return jsonb_build_object('ok', true, 'already', false, 'commerce_account_id', a.id, 'number', a.number,
    'status', a.status, 'owed_cents', a.owed_cents, 'currency', a.owed_currency, 'terminated_at', a.terminated_at,
    'guests', (select count(x.consumer_id) from public.commerce_refunds x where x.commerce_account_id = a.id),
    'gifts', v_gifts, 'bids', v_bids, 'notices', v_notices);
end;
$function$;
revoke all on function public.commerce_account_terminate(uuid, uuid, bigint, boolean, uuid, text, text) from public, anon, authenticated;
grant execute on function public.commerce_account_terminate(uuid, uuid, bigint, boolean, uuid, text, text) to service_role;
comment on function public.commerce_account_terminate(uuid, uuid, bigint, boolean, uuid, text, text) is
  'MESITA-7124: ends a place''s Commerce account for good, in one transaction: live bids out, gift links back to their sender, one commerce_refunds row per guest at face value, the debt as their sum (payment_due, or settled when nothing is owed), the signature ended and every sale off. The caller passes the amount the person confirmed. Codes: bad_request, note_required, not_available (the flag), not_found, owner_only, no_account, bid_in_flight, purchase_in_flight, bill_in_flight, not_signed, other_currency, amount_changed (with owed_cents). A second call answers the stored end with already true. Callers: business-commerce-terminate, admin-commerce-terminate.';

-- ── 8. Sales stay off until the next account ───────────────────────────────

create or replace function internal.place_settings_closed_guard()
 returns trigger
 language plpgsql
 security definer
 set search_path to 'pg_catalog', 'public', 'pg_temp'
as $function$
begin
  -- Only a write that touches Mesita's switches and leaves one not off. A
  -- fresh snapshot per statement: a close committed while this write waited
  -- on the settings row is seen here.
  if (new.admin_vouchers_off is not true or new.admin_pay_off is not true)
     and (tg_op = 'INSERT'
          or new.admin_vouchers_off is distinct from old.admin_vouchers_off
          or new.admin_pay_off is distinct from old.admin_pay_off) then
    if exists (select 1 from public.places p where p.id = new.place_id and p.closed_at is not null) then
      raise exception 'place_closed: place % is closed; reopen it before switching its sales back on', new.place_id
        using errcode = 'P0001';
    end if;
    -- MESITA-7124: a place whose Commerce account ended sells nothing until
    -- staff open its next one (commerce_account_open).
    if exists (select 1 from public.commerce_accounts a where a.place_id = new.place_id)
       and not exists (select 1 from public.commerce_accounts a where a.place_id = new.place_id and a.status = 'open') then
      raise exception 'commerce_account_terminated: place % has no open Commerce account; open the next one first', new.place_id
        using errcode = 'P0001';
    end if;
  end if;
  return new;
end;
$function$;

create or replace function public.commerce_account_open(p_place_id uuid, p_admin uuid, p_note text)
 returns jsonb
 language plpgsql
 security definer
 set search_path to 'pg_catalog', 'public', 'pg_temp'
as $function$
declare
  v_note text := nullif(btrim(coalesce(p_note, '')), '');
  v_place public.places%rowtype;
  v_last public.commerce_accounts;
  v_new public.commerce_accounts;
begin
  if p_place_id is null or p_admin is null then
    return jsonb_build_object('ok', false, 'code', 'bad_request');
  end if;
  if v_note is null or length(v_note) > 500 then
    return jsonb_build_object('ok', false, 'code', 'note_required');
  end if;
  -- The order every other door takes them in: the place's verification lock
  -- (a handover, a signature), its money lock (a sale, a close), its row.
  perform pg_advisory_xact_lock(hashtext('place_verification:' || p_place_id::text));
  perform pg_advisory_xact_lock(hashtextextended('wallet_purchase_cap:' || p_place_id::text, 0));
  select * into v_place from public.places where id = p_place_id for no key update;
  if not found then
    return jsonb_build_object('ok', false, 'code', 'not_found');
  end if;
  select * into v_last from public.commerce_accounts where place_id = p_place_id order by number desc limit 1;
  if not found then
    -- The first one opens by itself when the place connects Stripe.
    return jsonb_build_object('ok', false, 'code', 'no_account');
  end if;
  if v_last.status = 'open' then
    return jsonb_build_object('ok', false, 'code', 'already_open', 'number', v_last.number);
  end if;
  if v_last.status <> 'settled' then
    return jsonb_build_object('ok', false, 'code', 'not_settled', 'number', v_last.number, 'status', v_last.status);
  end if;
  if v_place.closed_at is not null or v_place.status::text = 'archived' then
    return jsonb_build_object('ok', false, 'code', 'place_closed');
  end if;
  if v_place.business_status is distinct from 'OPERATIONAL' then
    return jsonb_build_object('ok', false, 'code', 'not_operating', 'google', v_place.business_status);
  end if;

  insert into public.commerce_accounts (place_id, number, opened_by)
  values (p_place_id, v_last.number + 1, p_admin)
  returning * into v_new;
  -- MESITA-7108's rule, reused: an account no owner stands behind does not
  -- charge, so the owner confirms Stripe again (or connects another) before
  -- the new account sells. The signature and the lines start empty by
  -- themselves: they belonged to the last account. The nil id, not null: a
  -- place with no owner has a null one, which would read as confirmed.
  update public.place_payment_accounts
     set owner_id = '00000000-0000-0000-0000-000000000000' where place_id = p_place_id;
  -- MESITA-7124: the end switched Mesita's two switches off; the new account
  -- starts with them on. What it sells is still the owner's to turn on.
  update public.place_settings
     set admin_vouchers_off = false, admin_pay_off = false,
         admin_offers_by = p_admin, admin_offers_at = now(), admin_offers_note = v_note
   where place_id = p_place_id and (admin_vouchers_off or admin_pay_off);
  raise log '[commerce-account] %', jsonb_build_object('place_id', p_place_id, 'opened', v_new.number, 'by', p_admin);
  return jsonb_build_object('ok', true, 'place_id', p_place_id, 'commerce_account_id', v_new.id,
                            'number', v_new.number, 'opened_at', v_new.opened_at, 'note', v_note);
end;
$function$;

-- A place that ever signed is hidden, never deleted.
create or replace function public.place_archive(p_place_id uuid)
 returns jsonb
 language plpgsql
 security definer
 set search_path to 'pg_catalog', 'public', 'pg_temp'
as $function$
declare
  v_from text;
  v_now timestamptz := now();
  v_members integer;
  v_invites integer;
begin
  -- The same key as place_invite_accept and place_verification_approve.
  perform pg_advisory_xact_lock(hashtext('place_verification:' || p_place_id::text));

  select status::text into v_from from public.places where id = p_place_id for update;
  if not found then
    return jsonb_build_object('ok', false, 'code', 'not_found');
  end if;

  if v_from is distinct from 'archived' then
    -- MESITA-7097: guests' credit keeps the place. Test-mode credit does not.
    if exists (select 1 from public.wallet_entries where place_id = p_place_id and livemode
                group by commerce_account_id, currency having sum(amount_cents) > 0)
       or exists (select 1 from public.wallet_gifts where place_id = p_place_id and livemode and status = 'open')
       or exists (select 1 from public.wallet_purchases
                   where place_id = p_place_id and livemode and status in ('opening', 'open'))
       -- MESITA-7123: every account counts here, and one terminated but not
       -- settled still owes Mesita.
       or exists (select 1 from public.commerce_accounts
                   where place_id = p_place_id and livemode and status in ('payment_due', 'in_collection', 'clearing')) then
      return jsonb_build_object('ok', false, 'code', 'credit_owed');
    end if;
    -- MESITA-7124: a place that ever signed a Credit Account is a party to a
    -- contract with Mesita and its guests: hidden, never deleted, paid or not.
    if exists (select 1 from public.loyalty_cards_contracts where place_id = p_place_id) then
      return jsonb_build_object('ok', false, 'code', 'credit_account_signed');
    end if;
    update public.places set status = 'archived' where id = p_place_id;
  end if;

  update public.place_members
     set revoked_at = v_now, revoked_by = 'place_archived', updated_at = v_now
   where place_id = p_place_id and revoked_at is null;
  get diagnostics v_members = row_count;

  update public.place_invites
     set revoked_at = v_now
   where place_id = p_place_id and accepted_at is null and revoked_at is null;
  get diagnostics v_invites = row_count;

  return jsonb_build_object(
    'ok', true,
    'from', v_from,
    'archived_now', v_from is distinct from 'archived',
    'members_revoked', v_members,
    'invites_revoked', v_invites
  );
end;
$function$;
