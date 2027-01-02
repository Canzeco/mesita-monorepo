-- MESITA-8254: drops what only two deleted sales used. The Special voucher
-- (MESITA-8250: a place sold credit out of a Mesita Capital purchase) and the
-- browser purchase at one place (MESITA-8249) left the code before this.
-- Neither was ever switched on, and production held no row of either
-- (counted 2027-01-02). Every check in step 1 refuses the migration if one
-- exists.
--
-- Kept: special_advances, its payee rules and its three doors, and the
-- special kind of place_credit_lines (Growth capacity). Mesita Capital uses
-- them.
--
-- Rewritten whole: wallet_open_purchase (its newest text with both branches
-- out; bids still open here), internal.wallet_entry_link_lines,
-- internal.special_use, internal.special_status_fit, special_advances_list.
-- Patched in place (pg_get_functiondef, each text must match once):
-- wallet_credit_purchase, wallet_fee_returned, wallet_refund_purchase,
-- wallet_take_back_gift, place_credit_room_batch, wallet_bid_place_room.
--
-- What does not change: who may buy, the place's limit, the guest's limit,
-- the order credit draws on lines, and every refund.

begin;

set local lock_timeout = '5s';

-- ── 1. Nothing stored uses them ────────────────────────────────────────────

do $empty$
begin
  if exists (select 1 from public.wallet_purchases
              where voucher in ('special_small', 'special_big') or special_advance_id is not null or channel is not null
                 or given_back_cents <> 0 or coalesce(share_owed_cents, 0) <> 0 or coalesce(share_return_owed_cents, 0) <> 0
                 or share_return_settled_cents <> 0 or share_return_settled_at is not null or share_return_reference is not null) then
    raise exception 'MESITA-8254: a purchase still uses the Special or the browser sale';
  end if;
  if exists (select 1 from public.special_share_events) then
    raise exception 'MESITA-8254: special_share_events holds rows';
  end if;
  if exists (select 1 from public.special_advances where sold_cents <> 0) then
    raise exception 'MESITA-8254: an advance sold credit';
  end if;
  if exists (select 1 from public.wallet_entry_lines k join public.place_credit_lines l on l.id = k.line_id where l.kind = 'special') then
    raise exception 'MESITA-8254: credit is linked to a special line';
  end if;
  if exists (select 1 from public.app_config where cardinality(web_places) > 0) then
    raise exception 'MESITA-8254: web_places lists a place';
  end if;
end
$empty$;

-- ── 2. The sale: vouchers and bids, as before, and nothing else ────────────

create or replace function public.wallet_open_purchase(p_lead jsonb, p_followers jsonb, p_limit_cents bigint)
 returns jsonb
 language plpgsql
 security definer
 set search_path to 'pg_catalog', 'public', 'pg_temp'
as $function$
declare
  v_place uuid := (p_lead ->> 'place_id')::uuid;
  v_consumer uuid := (p_lead ->> 'consumer_id')::uuid;
  v_livemode boolean := (p_lead ->> 'livemode')::boolean;
  v_rows jsonb := jsonb_build_array(p_lead) || coalesce(p_followers, '[]'::jsonb);
  v_units text[];
  v_twin uuid;
  v_credit bigint;
  v_account uuid;
  v_limit bigint;
  v_lead uuid;
  -- Nested so the cast only ever runs on digits (AND promises no order).
  v_window smallint := case
    when (p_lead ->> 'pay_window_minutes') ~ '^[0-9]{1,3}$' then
      case when (p_lead ->> 'pay_window_minutes')::integer between 5 and 120
           then (p_lead ->> 'pay_window_minutes')::smallint end
  end;
  r jsonb;
begin
  -- One buy at a time per place: the checks and the rows below cannot
  -- interleave with another buy's.
  perform internal.place_capacity_lock(v_place);
  -- MESITA-7123: the twin, the limit and the signature below are the open
  -- Partner account's.
  v_account := internal.commerce_account_open_id(v_place);
  -- The same request again: the caller resumes its own row.
  if exists (select 1 from public.wallet_purchases
              where consumer_id = v_consumer and request_id = (p_lead ->> 'request_id')::uuid) then
    return jsonb_build_object('ok', false, 'code', 'duplicate');
  end if;
  -- MESITA-5848: one open purchase per guest, place and units. The newest
  -- open twin answers; the caller resumes it.
  select array_agg(x ->> 'voucher' order by x ->> 'voucher' collate "C") into v_units
    from jsonb_array_elements(v_rows) x;
  select l.id into v_twin
    from public.wallet_purchases l
   where l.consumer_id = v_consumer
     and l.commerce_account_id = v_account
     and l.livemode = v_livemode
     and l.basket_lead_id is null
     and exists (select 1 from public.wallet_purchases o
                  where (o.id = l.id or o.basket_lead_id = l.id)
                    and (o.status in ('opening', 'open')
                         -- MESITA-5906: under review and never paid blocks
                         -- for 24 hours from the purchase, then no more.
                         or (o.status = 'needs_review' and o.paid_at is null
                             and o.created_at > now() - interval '24 hours')))
     and (select array_agg(u.voucher order by u.voucher collate "C") from public.wallet_purchases u
           where u.id = l.id or u.basket_lead_id = l.id) = v_units
   order by l.created_at desc, l.id desc
   limit 1;
  if v_twin is not null then
    return jsonb_build_object('ok', false, 'code', 'duplicate', 'purchase_id', v_twin, 'twin', true);
  end if;
  select coalesce(sum((x ->> 'amount_cents')::bigint + coalesce((x ->> 'bonus_cents')::bigint, 0)), 0)
    into v_credit
    from jsonb_array_elements(v_rows) x;
  -- MESITA-5409: the limit is read here, inside the lock, so a buy that read
  -- a limit before it changed cannot pass after it. The caller's value is a
  -- hint that can only lower it.
  v_limit := public.place_credit_limit(v_place, v_livemode);
  if p_limit_cents is not null then v_limit := least(v_limit, p_limit_cents); end if;
  -- MESITA-7108: a new owner has not signed the Partner account yet, so the
  -- place sells no credit (vouchers and bids both open here). Its lines, its
  -- switches and the credit guests hold stay as they are.
  if internal.place_closing(v_place) or exists (select 1 from public.loyalty_cards_contracts c
              where c.commerce_account_id = v_account and c.ended_at is null and not c.owner_current) then
    v_limit := 0;
  end if;
  if v_limit is null
     or public.wallet_place_outstanding(v_place, p_lead ->> 'currency', v_livemode) + v_credit > v_limit then
    return jsonb_build_object('ok', false, 'code', 'place_cap');
  end if;
  -- MESITA-7247: and the guest's own limit here, under the same lock.
  declare
    g record;
  begin
    select * into g from public.guest_credit_room(v_consumer, v_place, p_lead ->> 'currency', v_livemode);
    if g.limit_cents is null or g.held_cents + v_credit > g.limit_cents then
      return jsonb_build_object('ok', false, 'code', 'guest_cap', 'held_cents', g.held_cents, 'limit_cents', g.limit_cents);
    end if;
  end;
  begin
    insert into public.wallet_purchases (consumer_id, place_id, amount_cents, currency, status, livemode,
                                         stripe_account_id, voucher, bonus_cents, application_fee_cents,
                                         request_id, pay_source, pay_with, origin, pay_window_minutes)
    values ((p_lead ->> 'consumer_id')::uuid, v_place, (p_lead ->> 'amount_cents')::integer, p_lead ->> 'currency',
            'opening', v_livemode, p_lead ->> 'stripe_account_id', p_lead ->> 'voucher',
            (p_lead ->> 'bonus_cents')::integer, (p_lead ->> 'application_fee_cents')::integer,
            (p_lead ->> 'request_id')::uuid, coalesce(p_lead ->> 'pay_source', 'card'), p_lead ->> 'pay_with',
            p_lead ->> 'origin', v_window)
    returning id into v_lead;
    for r in select x from jsonb_array_elements(coalesce(p_followers, '[]'::jsonb)) x loop
      insert into public.wallet_purchases (consumer_id, place_id, amount_cents, currency, status, livemode,
                                           stripe_account_id, voucher, bonus_cents, application_fee_cents,
                                           basket_lead_id, pay_source, pay_with, origin, pay_window_minutes)
      values ((r ->> 'consumer_id')::uuid, v_place, (r ->> 'amount_cents')::integer, r ->> 'currency',
              'opening', (r ->> 'livemode')::boolean, r ->> 'stripe_account_id', r ->> 'voucher',
              (r ->> 'bonus_cents')::integer, (r ->> 'application_fee_cents')::integer,
              v_lead, coalesce(r ->> 'pay_source', 'card'), r ->> 'pay_with', p_lead ->> 'origin', v_window);
    end loop;
  exception when unique_violation then
    -- All or nothing: the block's rows are rolled back. It is the request_id
    -- of a buy already open: the caller resumes its own row.
    return jsonb_build_object('ok', false, 'code', 'duplicate');
  end;
  return jsonb_build_object('ok', true, 'purchase_id', v_lead);
end;
$function$;

comment on function public.wallet_open_purchase(jsonb, jsonb, bigint) is
  'MESITA-5552, MESITA-8254: opens a voucher or bid purchase under the place''s money lock (wallet_purchase_cap): the checks and the rows are one step. Answers { ok: true, purchase_id } or { ok: false, code }. Codes: duplicate (the same request, or an open twin with purchase_id and twin), place_cap (everything the place owes its guests plus this credit passes its balance limit), guest_cap (with held_cents and limit_cents). Callers: voucher-open.ts, wallet_bid_accept_open. Service role only.';

-- ── 3. The ledger links: everything sold draws on standard lines ───────────

create or replace function internal.wallet_entry_link_lines(p_entry public.wallet_entries)
 returns void
 language plpgsql
 security definer
 set search_path to 'pg_catalog', 'public', 'pg_temp'
as $function$
declare
  v_left bigint := abs(p_entry.amount_cents);
  v_take bigint;
  r record;
begin
  -- A gift moves credit between two guests; the place owes the same.
  if p_entry.kind in ('gift_out', 'gift_in', 'gift_back') then
    return;
  end if;
  -- MESITA-7123: the lines of the entry's own Partner account.
  -- One entry at a time per place, and never while a buy reads the limit.
  perform internal.place_capacity_lock(p_entry.place_id);
  if exists (select 1 from public.wallet_entry_lines k where k.entry_id = p_entry.id) then
    return;
  end if;

  if p_entry.amount_cents > 0 then
    -- Issuance: the oldest live standard line with room (MESITA-6751:
    -- accepted only). What no line can hold is a link with no line.
    for r in
      select l.id,
             l.local_cents - coalesce((select sum(k.amount_cents) from public.wallet_entry_lines k where k.line_id = l.id), 0) as room_cents
        from public.place_credit_lines l
       where l.commerce_account_id = p_entry.commerce_account_id
         and l.livemode = p_entry.livemode
         and l.currency = p_entry.currency
         and l.kind = 'standard'
         and l.status = 'approved'
         and l.accepted_at is not null
         and l.ended_at is null
       order by l.signed_at, l.id
    loop
      exit when v_left = 0;
      v_take := least(v_left, greatest(r.room_cents, 0));
      if v_take > 0 then
        insert into public.wallet_entry_lines (entry_id, line_id, amount_cents) values (p_entry.id, r.id, v_take);
        v_left := v_left - v_take;
      end if;
    end loop;
    if v_left > 0 then
      insert into public.wallet_entry_lines (entry_id, line_id, amount_cents) values (p_entry.id, null, v_left);
    end if;
  else
    -- Credit removed repays the oldest standard line that is owed, ended or not.
    for r in
      select l.id, b.owed_cents
        from public.place_credit_lines l
        cross join lateral (select coalesce(sum(k.amount_cents), 0) as owed_cents
                              from public.wallet_entry_lines k where k.line_id = l.id) b
       where l.commerce_account_id = p_entry.commerce_account_id
         and l.livemode = p_entry.livemode
         and l.currency = p_entry.currency
         and l.kind = 'standard'
         and b.owed_cents > 0
       order by l.signed_at, l.id
    loop
      exit when v_left = 0;
      v_take := least(v_left, r.owed_cents);
      insert into public.wallet_entry_lines (entry_id, line_id, amount_cents) values (p_entry.id, r.id, -v_take);
      v_left := v_left - v_take;
    end loop;
    if v_left > 0 then
      insert into public.wallet_entry_lines (entry_id, line_id, amount_cents) values (p_entry.id, null, -v_left);
    end if;
  end if;
end;
$function$;

comment on function internal.wallet_entry_link_lines(public.wallet_entries) is
  'MESITA-5590, MESITA-8254: writes one ledger entry''s links (wallet_entry_lines) under the place''s lock (wallet_purchase_cap, the buy''s). Credit added draws on the oldest live standard line with room (signed_at, id); credit removed repays the oldest standard line that is owed, ended or not. The part no line can hold is a link with no line. A special line is never linked: nothing sold draws on it. Gift entries write none; an entry that has links is left alone. Called by the trigger wallet_entries_link_lines and by the backfill.';

-- ── 4. The money functions that carried a Special step ─────────────────────

do $patch$
declare
  r record;
  v_def text;
begin
  for r in
    select * from (values
      (1, 'public.wallet_credit_purchase(uuid, text, timestamptz, timestamptz)'::regprocedure,
$old$  -- MESITA-7718: a Special purchase whose credit went back to its advance
  -- (it failed or expired) and is paid after all takes that credit from the
  -- same advance again, even past its face: the money is taken, so the credit
  -- is never refused. The advance stops selling once a special_small no
  -- longer fits; cron-wallet-reconcile reports the amount over the face. A
  -- closed advance counts it too and stays closed. Under the place's money
  -- lock, then the advance row.
  if v.special_advance_id is not null and v.given_back_cents > 0 then
    perform internal.place_capacity_lock(v.place_id);
    update public.special_advances
       set sold_cents = sold_cents + v.given_back_cents,
           status = case when status in ('selling', 'sold_out')
                         then internal.special_status_fit(face_cents, sold_cents + v.given_back_cents, currency) else status end,
           updated_at = now()
     where id = v.special_advance_id;
  end if;

$old$, ''),
      (2, 'public.wallet_credit_purchase(uuid, text, timestamptz, timestamptz)'::regprocedure,
$old$         stripe_payment_intent_id = coalesce(p_payment_intent, stripe_payment_intent_id),
         -- MESITA-7718: the credit is the purchase's again; and a Special
         -- purchase paid without the application-fee mark owes Mesita's share.
         given_back_cents = 0,
         share_owed_cents = case when special_advance_id is not null and fee_collected is distinct from 'application_fee'
                                 then application_fee_cents else share_owed_cents end
$old$,
$new$         stripe_payment_intent_id = coalesce(p_payment_intent, stripe_payment_intent_id)
$new$),
      (3, 'public.wallet_fee_returned(uuid, integer)'::regprocedure,
$old$  -- MESITA-7718: on a Special purchase, what is owed back is restated.
  perform internal.special_share_restate(v.id);
$old$, ''),
      (4, 'public.wallet_refund_purchase(uuid, integer, text)'::regprocedure,
$old$  -- MESITA-7718: a Special purchase gives the reversed credit back to its
  -- advance, and what is owed for Mesita's share is restated. No code
  -- returns the share itself.
  perform internal.special_reversal_apply(v.id, v_reversed::bigint);
$old$, ''),
      (5, 'public.wallet_take_back_gift(uuid, uuid)'::regprocedure,
$old$    -- MESITA-7718: the same for the reversal this gift just paid.
    perform internal.special_reversal_apply(p.id, v_take::bigint);
$old$, ''),
      (6, 'public.place_credit_room_batch(uuid[], boolean)'::regprocedure,
       'public.place_standard_outstanding(p.id, lower(p.currency), p_livemode),',
       'public.wallet_place_outstanding(p.id, lower(p.currency), p_livemode)::bigint,'),
      (7, 'public.wallet_bid_place_room(uuid, boolean)'::regprocedure,
       'v_limit - public.place_standard_outstanding(p_place_id, v_currency, p_livemode)',
       'v_limit - public.wallet_place_outstanding(p_place_id, v_currency, p_livemode)')
    ) as t (n, f, v_old, v_new)
    order by n
  loop
    v_def := pg_get_functiondef(r.f);
    if (length(v_def) - length(replace(v_def, r.v_old, ''))) <> length(r.v_old) then
      raise exception 'MESITA-8254: patch % of % no longer matches once', r.n, r.f;
    end if;
    execute replace(v_def, r.v_old, r.v_new);
  end loop;
end
$patch$;

comment on function public.wallet_bid_place_room(uuid, boolean) is
  'MESITA-7662, MESITA-8254: the room a place has for more credit of its own now, in hundredths of its own currency: its balance limit (place_credit_limit_info) less everything it owes its guests (wallet_place_outstanding), never under 0; 0 for a place with no limit. Service role only.';

-- ── 5. Mesita Capital's own functions, without a sale ──────────────────────

create or replace function internal.special_status_fit(p_face_cents bigint, p_sold_cents bigint, p_currency text)
 returns text
 language sql
 stable
 security definer
 set search_path to 'pg_catalog', 'public', 'pg_temp'
as $function$
  select case when p_face_cents > p_sold_cents then 'selling' else 'sold_out' end;
$function$;
comment on function internal.special_status_fit(bigint, bigint, text) is
  'MESITA-7718, MESITA-8254: selling while the advance has face left, else sold_out. Nothing sells an advance''s credit yet, so sold_cents is 0. Asked when an advance is recorded and when it resumes.';

create or replace function internal.special_use(p_commerce_account_id uuid, p_currency text, p_livemode boolean)
 returns table(linked_owed_cents bigint, in_flight_cents bigint, open_face_cents bigint)
 language sql
 stable
 security definer
 set search_path to 'pg_catalog', 'public', 'pg_temp'
as $function$
  select
    -- Nothing sells Mesita Capital's credit yet, so no credit is linked to a
    -- special line and none is being paid for.
    0::bigint,
    0::bigint,
    -- The face left on the advances that are not closed.
    coalesce((select sum(greatest(a.face_cents - a.sold_cents, 0))
                from public.special_advances a
               where a.commerce_account_id = p_commerce_account_id and a.livemode = p_livemode
                 and a.currency = p_currency and a.status <> 'closed'), 0)::bigint;
$function$;
comment on function internal.special_use(uuid, text, boolean) is
  'MESITA-7718, MESITA-8254: what a Partner account''s Growth capacity is used by: the face left on its open advances. linked_owed_cents (credit sold that guests hold) and in_flight_cents (credit being paid for) are 0 until something sells that credit. Recording an advance is refused when these plus the new face pass the live special limit.';

create or replace function public.special_advances_list(p_place_id uuid, p_livemode boolean)
 returns jsonb
 language sql
 stable
 security definer
 set search_path to 'pg_catalog', 'public', 'pg_temp'
as $function$
  with adv as (
    select a.* from public.special_advances a
     where a.livemode = p_livemode and (p_place_id is null or a.place_id = p_place_id)
  ),
  pl as (
    select p.id, p.name, lower(p.currency) as currency,
           internal.commerce_account_open_id(p.id) as account_id,
           coalesce(public.place_special_limit(p.id, p_livemode), 0) as limit_cents,
           y.stripe_account_id as payee_account, y.stop as payee_stop
      from public.places p
      left join lateral internal.special_payee(p.id, p_livemode) y on true
     where p.id = p_place_id or p.id in (select place_id from adv)
  )
  select jsonb_build_object(
    'ok', true,
    'livemode', p_livemode,
    'places', coalesce((
      select jsonb_agg(jsonb_build_object(
               'place_id', pl.id, 'place_name', pl.name, 'currency', pl.currency,
               'limit_cents', pl.limit_cents,
               'linked_owed_cents', u.linked_owed_cents, 'in_flight_cents', u.in_flight_cents,
               'open_face_cents', u.open_face_cents,
               'max_face_cents', greatest(pl.limit_cents - u.linked_owed_cents - u.in_flight_cents - u.open_face_cents, 0),
               -- Who a new advance is paid to, or why none can be recorded.
               'payee_stripe_account_id', pl.payee_account,
               'payee_stop', pl.payee_stop)
             order by pl.name, pl.id)
        from pl
        left join lateral internal.special_use(pl.account_id, pl.currency, p_livemode) u on true), '[]'::jsonb),
    'advances', coalesce((
      select jsonb_agg(jsonb_build_object(
               'id', a.id, 'place_id', a.place_id, 'place_name', pl.name,
               'commerce_account_id', a.commerce_account_id, 'livemode', a.livemode,
               'paid_cents', a.paid_cents, 'face_cents', a.face_cents, 'sold_cents', a.sold_cents,
               'remaining_face_cents', greatest(a.face_cents - a.sold_cents, 0),
               'currency', a.currency, 'paid_reference', a.paid_reference,
               'payee_stripe_account_id', a.payee_stripe_account_id, 'payee_owner_id', a.payee_owner_id,
               'status', a.status, 'closed_reason', a.closed_reason, 'closed_at', a.closed_at,
               'created_by', a.created_by, 'created_at', a.created_at, 'updated_at', a.updated_at)
             order by a.created_at desc, a.id)
        from adv a
        join pl on pl.id = a.place_id), '[]'::jsonb));
$function$;
comment on function public.special_advances_list(uuid, boolean) is
  'MESITA-7718, MESITA-7767, MESITA-8254 (operator): the advances of one place, or of every place when p_place_id is null, in one Stripe mode, newest first. Answers { ok, livemode, places, advances }. places: one row per place with its live special limit, what uses it (linked_owed_cents, in_flight_cents, open_face_cents), max_face_cents (the largest face a new advance may have by the special limit), and payee_stripe_account_id (the place''s own Stripe account a new advance is paid to) or payee_stop (why none can be recorded: no_payee_account, payee_not_confirmed). advances: each with its amounts, remaining_face_cents, status, paid_reference and its payee (payee_stripe_account_id, payee_owner_id). Admin only: it carries the references and the payees. Called by admin-special-advances-list and business-payments-get. Service role only.';

comment on function public.special_advance_set_status(uuid, text, text, uuid) is
  'MESITA-7718 (operator): pause, resume or close an advance, under the place''s money lock and the advance''s row lock. close: final, needs a reason (at most 500 characters); the face left is no longer Mesita''s to sell and the place owes nothing. Codes: bad_request, reason_required, not_found, advance_closed, not_paused (with status). A second pause or close answers ok with already true and writes nothing. Each change writes an audit row. Called by admin-special-advance-status. Service role only.';

-- ── 6. What nothing calls any more ─────────────────────────────────────────

drop trigger wallet_purchases_special_give_back on public.wallet_purchases;
drop function internal.wallet_purchases_special_give_back();
drop function internal.special_reversal_apply(uuid, bigint);
drop function internal.special_give_back(uuid, bigint);
drop function internal.special_share_restate(uuid);
drop function public.special_share_return_settle(uuid, text, uuid, bigint);
drop function public.special_fee_refunded_apply(uuid, text, bigint);
drop function public.place_special_left_batch(uuid[], boolean);
drop function public.place_standard_outstanding(uuid, text, boolean);
drop function internal.special_place_stop(uuid, boolean);
drop function internal.special_voucher_credit(text, text);
drop function internal.collect_special_share();
drop function internal.special_config_bps(text);

drop table public.special_share_events;

alter table public.wallet_purchases
  drop constraint wallet_purchases_special_advance_check,
  drop constraint wallet_purchases_share_amounts_check,
  drop constraint wallet_purchases_given_back_check,
  drop constraint wallet_purchases_channel_check,
  drop constraint wallet_purchases_voucher_check;
drop index public.wallet_purchases_special_advance_idx;
alter table public.wallet_purchases
  drop column special_advance_id,
  drop column given_back_cents,
  drop column share_owed_cents,
  drop column share_return_owed_cents,
  drop column share_return_settled_cents,
  drop column share_return_settled_at,
  drop column share_return_reference,
  drop column channel;
alter table public.wallet_purchases
  add constraint wallet_purchases_voucher_check
  check (voucher is null or voucher in ('voucher_200', 'voucher_1000', 'voucher_5000', 'bid'));
drop function internal.voucher_is_special(text);

alter table public.app_config drop constraint app_config_special_config_check;
alter table public.app_config
  drop column special_config,
  drop column web_places;
drop function internal.special_config_valid(jsonb);

-- ── 7. Nothing that stays names what went ──────────────────────────────────

do $check$
declare
  v_left text;
begin
  select string_agg(n.nspname || '.' || p.proname, ', ' order by p.proname) into v_left
    from pg_proc p
    join pg_namespace n on n.oid = p.pronamespace
   where n.nspname in ('public', 'internal')
     and p.prosrc ~ '(special_small|special_big|voucher_is_special|special_give_back|special_reversal_apply|special_share_|special_config|special_place_stop|special_voucher_credit|special_fee_refunded|place_special_left|place_standard_outstanding|collect_special_share|given_back_cents|share_owed_cents|share_return_|web_places)';
  if v_left is not null then
    raise exception 'MESITA-8254: still named by %', v_left;
  end if;
end
$check$;

commit;
