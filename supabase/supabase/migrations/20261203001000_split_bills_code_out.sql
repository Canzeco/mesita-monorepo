-- MESITA-5456: split bills and waiter-origin tabs are gone for good (Pato,
-- 2026-12-02). This is the "stop using it" half of an expand/contract change:
-- after it no SQL function body here reads or writes pay_tabs.parent_tab_id,
-- split_at, split_ways or origin, and the Edge Functions stop too (same PR).
--
-- Live data at the time: 0 split tables, 0 shares, every pay_tabs row origin
-- 'guest'. So `origin <> 'guest'` is always false and `origin = 'guest'`
-- always true, and every split/share branch is dead; each body below is the
-- live body (pg_get_functiondef) minus that logic, signatures, return types,
-- SECURITY DEFINER and search_path unchanged (create or replace keeps grants).
--
-- 1. pay_tabs.origin defaults to 'guest' (it was 'waiter'), so
--    pay_guest_insert_closed can stop writing it before the column drop.
-- 2. Reads:
--    place_visit_rows   a Visit is a paid, signed bill (the waiter-tab legs
--                       were dead); parent_tab_id / split_at / shares /
--                       shares_total_cents stay in the row type as null / 0
--                       until the drop PR (callers select by name).
--    place_monitor_list 'split' false, 'shares' 0, 'shares_total_cents' 0
--                       (web-business still reads them); 'share' removed (no
--                       reader).
--    place_customers    no split-table exclusion.
--    pay_tab_guest_end, pay_tab_guest_remint, pay_tab_guest_settle,
--    pay_tab_verify, wallet_card_held, pay_tabs_close_guest: the origin check
--                       goes.
--    pay_tabs_follow_parts: a failed card always cancels the tab (the guest
--                       leg); the waiter re-bill leg goes.
-- 3. Not here: the columns, pay_tabs_split_guard, pay_tabs_follow_shares,
--    pay_tab_left and their triggers/constraints/indexes. A later PR drops
--    them together once main no longer reads them.
--
-- Rollback: re-run the previous definitions (20261122240000_monitor_tables,
-- 20261130240000_visits_not_paid and the migrations that last defined the
-- pay_* functions) and `alter column origin set default 'waiter'`. No data
-- changes here.

alter table public.pay_tabs alter column origin set default 'guest';

-- ── 2. Reads ────────────────────────────────────────────────────────────────

CREATE OR REPLACE FUNCTION public.place_visit_rows(p_place_id uuid, p_livemode boolean)
 RETURNS TABLE(id uuid, consumer_id uuid, at timestamp with time zone, status text, bill_cents integer, tip_cents integer, credit_cents integer, cash_bill_cents integer, cash_tip_cents integer, card_bill_cents integer, card_tip_cents integer, ticket text, waiter_name text, parent_tab_id uuid, split_at timestamp with time zone, shares integer, shares_total_cents bigint, refunded_cents bigint)
 LANGUAGE sql
 STABLE SECURITY DEFINER
 SET search_path TO 'public'
AS $function$
  -- MESITA-5456: every tab is a guest's and none is split; a Visit is a paid
  -- bill the waiter signed. The split columns stay null / 0 until they drop.
  select t.id, t.consumer_id, coalesce(t.paid_at, t.created_at),
         t.status, t.bill_cents, t.tip_cents,
         coalesce(t.credit_cents, 0), coalesce(t.cash_bill_cents, 0), coalesce(t.cash_tip_cents, 0),
         coalesce(t.card_bill_cents, 0), coalesce(t.card_tip_cents, 0),
         t.ticket, t.waiter_name, null::uuid, null::timestamptz,
         0, 0::bigint,
         (select coalesce(sum(p.refunded_cents + p.credit_refunded_cents), 0)::bigint
            from public.wallet_payments p where p.tab_id = t.id and p.paid_at is not null)
    from public.pay_tabs t
   where t.place_id = p_place_id and t.livemode = p_livemode
     and t.status = 'paid' and t.verified_at is not null
$function$;

CREATE OR REPLACE FUNCTION public.place_monitor_list(p_place_id uuid, p_livemode boolean, p_kind text, p_customer text DEFAULT NULL::text, p_id uuid DEFAULT NULL::uuid, p_before jsonb DEFAULT NULL::jsonb)
 RETURNS jsonb
 LANGUAGE plpgsql
 STABLE SECURITY DEFINER
 SET search_path TO 'public'
AS $function$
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
    -- Visits: the bills place_visit_rows keeps (MESITA-4682), with how each
    -- was settled read from the bill row itself. MESITA-5456: no bill is
    -- split; 'split', 'shares' and 'shares_total_cents' stay constant for
    -- the Business app until it stops reading them.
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
             'waiter_name', t.waiter_name,
             -- MESITA-4703: the cashback this bill earned (MESITA-4698), 0 when none.
             'cashback_cents', coalesce((select sum(e.amount_cents) from public.wallet_entries e
                                          where e.tab_id = t.id and e.kind = 'cashback'), 0)) as payload,
           coalesce((select jsonb_agg(jsonb_build_object('kind', 'payment', 'id', p.id) order by p.created_at)
                       from public.wallet_payments p
                      where p.tab_id = t.id and p.paid_at is not null), '[]'::jsonb) as links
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
             'waiter_name', pb.waiter_name,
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
           (case when p.tab_id is not null then jsonb_build_array(jsonb_build_object('kind', 'visit', 'id', p.tab_id)) else '[]'::jsonb end)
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
           || (case when pay.tab_id is not null then jsonb_build_array(jsonb_build_object('kind', 'visit', 'id', pay.tab_id)) else '[]'::jsonb end)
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
end;
$function$;

CREATE OR REPLACE FUNCTION public.place_customers(p_place_id uuid, p_livemode boolean, p_customer text DEFAULT NULL::text, p_before jsonb DEFAULT NULL::jsonb)
 RETURNS jsonb
 LANGUAGE plpgsql
 STABLE SECURITY DEFINER
 SET search_path TO 'public'
AS $function$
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
      from public.pay_tabs t
     where t.place_id = p_place_id and t.livemode = p_livemode and t.consumer_id is not null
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
end;
$function$;

-- ── 2b. The pay functions: no origin check ─────────────────────────────────

CREATE OR REPLACE FUNCTION public.pay_guest_insert_closed(p_attempt guest_pay_attempts, p_now timestamp with time zone)
 RETURNS uuid
 LANGUAGE plpgsql
 SECURITY DEFINER
 SET search_path TO 'public'
AS $function$
declare
  v_id uuid;
  v_waiter uuid;
  v_waiter_name text;
  v_key constant text := 'cc873e0cc5c6d9a278d6804d17e2b06e46cd1e68701b86cbe7a87675f6121775';
begin
  -- The name typed with the code, when the place asks for one (MESITA-4904). A waiter-led
  -- attempt's request id is its bill.
  select w.id, b.waiter_name into v_waiter, v_waiter_name
    from public.pay_bills b join public.place_waiters w on w.id = b.waiter_id
   where b.id = p_attempt.request_id and b.consumer_id = p_attempt.consumer_id and b.place_id = p_attempt.place_id;
  -- MESITA-5456: origin is left to its default ('guest').
  insert into public.pay_tabs (
    place_id, consumer_id, token_hash, status, currency, livemode,
    bill_cents, tip_cents, bill_version, billed_at, pay_request_id,
    credit_cents, cash_bill_cents, cash_tip_cents, card_bill_cents, card_tip_cents,
    cash_received_cents, paying_at, paid_at, verified_at, verified_key_hash,
    expires_at, cashback_line, cashback_bps, waiter_id, waiter_name)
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
    p_attempt.cashback_line, p_attempt.cashback_bps, v_waiter, v_waiter_name)
  returning id into v_id;
  if p_attempt.payment_id is not null then
    update public.wallet_payments set tab_id = v_id, updated_at = now() where id = p_attempt.payment_id;
  end if;
  update public.guest_pay_attempts
     set status = 'closed', tab_id = v_id
   where id = p_attempt.id;
  return v_id;
end;
$function$;

CREATE OR REPLACE FUNCTION public.pay_tab_guest_end(p_tab_id uuid, p_now timestamp with time zone DEFAULT now())
 RETURNS boolean
 LANGUAGE plpgsql
 SECURITY DEFINER
 SET search_path TO 'public'
AS $function$
declare
  v public.pay_tabs;
  w public.wallet_payments;
  v_res jsonb;
  v_pay uuid;
begin
  select * into v from public.pay_tabs where id = p_tab_id for update;
  if not found or v.status <> 'paying' or v.verified_at is not null then
    return false;
  end if;
  -- MESITA-3856: the cron never touches a bill being captured or a card
  -- still going through; a held card expires with the bill.
  if v.signing_at is not null or exists (select 1 from public.wallet_payments
              where tab_id = v.id and part = 'card' and status in ('opening', 'open') and held_at is null) then
    return false;
  end if;

  select * into w from public.wallet_payments
   where tab_id = v.id and part = 'outside' and paid_at is null
   order by created_at desc limit 1
   for update;
  if found then
    if w.status in ('opening', 'open') then
      update public.wallet_payments set status = 'expired', stripe_error = coalesce(stripe_error, 'not_verified'), updated_at = now()
       where id = w.id;
    end if;
    -- MESITA-3843: an unsigned bill spends no credit; expiring the row
    -- releases what it held.
  end if;
  update public.wallet_payments set status = 'expired', stripe_error = coalesce(stripe_error, 'not_verified'), updated_at = now()
   where tab_id = v.id and part in ('credit', 'card') and status in ('opening', 'open') and paid_at is null;

  update public.pay_tabs t
     set status = case when exists (select 1 from public.wallet_payments p where p.tab_id = t.id and p.paid_at is not null)
                       then 'paid' else 'expired' end,
         paid_at = case when exists (select 1 from public.wallet_payments p where p.tab_id = t.id and p.paid_at is not null)
                        then coalesce(t.paid_at, p_now) end,
         end_reason = case when exists (select 1 from public.wallet_payments p where p.tab_id = t.id and p.paid_at is not null)
                           then null else 'expired' end,
         updated_at = now()
   where t.id = v.id;
  raise log '[pay-tab] %', jsonb_build_object('tab_id', v.id, 'place_id', v.place_id, 'from', 'paying', 'to', 'ended', 'reason', 'expired');
  return true;
end;
$function$;

CREATE OR REPLACE FUNCTION public.pay_tab_guest_remint(p_tab_id uuid, p_consumer_id uuid, p_token_hash text, p_now timestamp with time zone DEFAULT now())
 RETURNS jsonb
 LANGUAGE plpgsql
 SECURITY DEFINER
 SET search_path TO 'public'
AS $function$
declare
  v public.pay_tabs;
begin
  select * into v from public.pay_tabs where id = p_tab_id;
  if not found or v.consumer_id is distinct from p_consumer_id then
    return jsonb_build_object('ok', false, 'code', 'not_found');
  end if;
  perform public.wallet_lock(v.consumer_id, v.place_id);
  select * into v from public.pay_tabs where id = p_tab_id for update;
  if v.verified_at is not null then
    return jsonb_build_object('ok', false, 'code', 'verified');
  end if;
  if v.status not in ('paying', 'paid') or v.expires_at <= p_now then
    return jsonb_build_object('ok', false, 'code', 'expired');
  end if;
  update public.pay_tabs set token_hash = p_token_hash, updated_at = now() where id = v.id;
  return jsonb_build_object('ok', true, 'outcome', 'reminted', 'tab_id', v.id);
end;
$function$;

CREATE OR REPLACE FUNCTION public.pay_tab_guest_settle(p_tab_id uuid, p_now timestamp with time zone DEFAULT now())
 RETURNS jsonb
 LANGUAGE plpgsql
 SECURITY DEFINER
 SET search_path TO 'public'
AS $function$
declare
  v public.pay_tabs;
  w public.wallet_payments;
  v_key constant text := 'cc873e0cc5c6d9a278d6804d17e2b06e46cd1e68701b86cbe7a87675f6121775';
begin
  select * into v from public.pay_tabs where id = p_tab_id;
  if not found then
    return jsonb_build_object('ok', false, 'code', 'not_found');
  end if;
  perform public.wallet_lock(v.consumer_id, v.place_id);
  select * into v from public.pay_tabs where id = p_tab_id for update;

  if v.verified_at is not null then
    return jsonb_build_object('ok', true, 'outcome', 'already', 'tab_id', v.id, 'status', v.status);
  end if;
  if v.status not in ('paying', 'paid') then
    return jsonb_build_object('ok', false, 'code', v.status);
  end if;
  if coalesce(v.cash_bill_cents, 0) + coalesce(v.cash_tip_cents, 0) > 0 then
    return jsonb_build_object('ok', true, 'outcome', 'cash_due', 'tab_id', v.id, 'status', v.status);
  end if;
  if exists (
    select 1 from public.wallet_payments
     where tab_id = v.id and part = 'card' and held_at is not null and paid_at is null
  ) then
    return jsonb_build_object('ok', true, 'outcome', 'held', 'tab_id', v.id, 'status', v.status);
  end if;
  if exists (
    select 1 from public.wallet_payments
     where tab_id = v.id and part = 'card' and status in ('opening', 'open')
  ) then
    return jsonb_build_object('ok', false, 'code', 'card_pending');
  end if;

  for w in
    select * from public.wallet_payments
     where tab_id = v.id and part = 'credit' and status = 'open' and paid_at is null
     for update
  loop
    update public.wallet_payments set status = 'paid', paid_at = p_now, updated_at = now() where id = w.id;
    insert into public.wallet_entries (consumer_id, place_id, kind, amount_cents, currency, payment_id, livemode, available_at)
    values (w.consumer_id, w.place_id, 'spend', -w.credit_cents, w.currency, w.id, w.livemode, p_now);
  end loop;

  update public.pay_tabs
     set status = 'paid', paid_at = coalesce(paid_at, p_now),
         verified_at = p_now, verified_key_hash = v_key, updated_at = now()
   where id = v.id;
  return jsonb_build_object('ok', true, 'outcome', 'settled', 'tab_id', v.id, 'status', 'paid');
end;
$function$;

CREATE OR REPLACE FUNCTION public.pay_tab_verify(p_tab_id uuid, p_place_id uuid, p_staff_key_hash text, p_received_cents integer DEFAULT NULL::integer, p_now timestamp with time zone DEFAULT now())
 RETURNS jsonb
 LANGUAGE plpgsql
 SECURITY DEFINER
 SET search_path TO 'public'
AS $function$
declare
  v public.pay_tabs;
  w public.wallet_payments;
  v_received integer;
  v_tip integer;
  v_res jsonb;
begin
  if p_staff_key_hash is null or p_staff_key_hash !~ '^[0-9a-f]{64}$' then
    raise exception 'pay_tab_verify: a staff key hash is required';
  end if;
  select * into v from public.pay_tabs where id = p_tab_id;
  if not found then
    return jsonb_build_object('ok', false, 'code', 'not_found');
  end if;
  if v.place_id is distinct from p_place_id then
    return jsonb_build_object('ok', false, 'code', 'forbidden');
  end if;
  perform public.wallet_lock(v.consumer_id, v.place_id);
  select * into v from public.pay_tabs where id = p_tab_id for update;

  if v.verified_at is not null then
    return jsonb_build_object('ok', true, 'outcome', 'already_verified', 'tab_id', v.id,
      'verified_at', v.verified_at, 'same_phone', v.verified_key_hash = p_staff_key_hash);
  end if;
  if v.status in ('cancelled', 'expired') then
    return jsonb_build_object('ok', false, 'code', v.status);
  end if;
  -- MESITA-3856: a capture the waiter started before the window closed finishes.
  if v.expires_at <= p_now and v.signing_at is null then
    return jsonb_build_object('ok', false, 'code', 'expired', 'expires_at', v.expires_at);
  end if;
  if exists (select 1 from public.wallet_payments where tab_id = v.id and part = 'card' and status in ('opening', 'open')) then
    return jsonb_build_object('ok', false, 'code', 'card_pending');
  end if;

  -- MESITA-3843: the credit held for this bill is spent now, at the signature.
  for w in
    select * from public.wallet_payments
     where tab_id = v.id and part = 'credit' and status = 'open' and paid_at is null
     for update
  loop
    update public.wallet_payments set status = 'paid', paid_at = p_now, updated_at = now() where id = w.id;
    insert into public.wallet_entries (consumer_id, place_id, kind, amount_cents, currency, payment_id, livemode, available_at)
    values (w.consumer_id, w.place_id, 'spend', -w.credit_cents, w.currency, w.id, w.livemode, p_now);
  end loop;

  if v.status = 'paying' and v.cash_bill_cents + v.cash_tip_cents = 0 then
    update public.pay_tabs
       set status = 'paid', paid_at = coalesce(paid_at, p_now),
           verified_at = p_now, verified_key_hash = p_staff_key_hash, updated_at = now()
     where id = v.id;
    raise log '[pay-tab] %', jsonb_build_object('tab_id', v.id, 'place_id', v.place_id, 'from', 'paying', 'to', 'paid', 'reason', 'signed');
    return jsonb_build_object('ok', true, 'outcome', 'verified', 'tab_id', v.id, 'verified_at', p_now);
  end if;

  if v.status = 'paying' and v.cash_bill_cents + v.cash_tip_cents > 0 then
    v_received := coalesce(p_received_cents, v.cash_bill_cents + v.cash_tip_cents);
    if v_received < 0 or v_received > 10000000 then
      return jsonb_build_object('ok', false, 'code', 'amount_required');
    end if;
    if v_received < v.cash_bill_cents then
      return jsonb_build_object('ok', false, 'code', 'short', 'missing_cents', v.cash_bill_cents - v_received,
        'cash_bill_cents', v.cash_bill_cents);
    end if;
    v_tip := least(v.cash_tip_cents, v_received - v.cash_bill_cents);
    if v.cash_bill_cents > 0 then
      select * into w from public.wallet_payments
       where tab_id = v.id and part = 'outside' and status in ('opening', 'open', 'paid')
       order by created_at desc limit 1
       for update;
      if not found then
        return jsonb_build_object('ok', false, 'code', 'expired');
      end if;
      if w.paid_at is null then
        update public.wallet_payments set tip_cents = v_tip, updated_at = now() where id = w.id;
      end if;
      v_res := public.wallet_confirm_outside(w.id, p_now);
      if not coalesce((v_res ->> 'ok')::boolean, false) then
        return v_res;
      end if;
    end if;
    update public.pay_tabs
       set status = 'paid', paid_at = coalesce(paid_at, p_now), cash_received_cents = v_received, cash_tip_cents = v_tip,
           verified_at = p_now, verified_key_hash = p_staff_key_hash, updated_at = now()
     where id = v.id;
    raise log '[pay-tab] %', jsonb_build_object('tab_id', v.id, 'place_id', v.place_id, 'from', 'paying', 'to', 'paid', 'reason', 'signed');
    return jsonb_build_object('ok', true, 'outcome', 'verified', 'tab_id', v.id, 'verified_at', p_now,
      'cash_received_cents', v_received, 'cash_tip_cents', v_tip);
  end if;

  if v.status = 'paid' then
    update public.pay_tabs set verified_at = p_now, verified_key_hash = p_staff_key_hash, updated_at = now()
     where id = v.id;
    return jsonb_build_object('ok', true, 'outcome', 'verified', 'tab_id', v.id, 'verified_at', p_now);
  end if;
  return jsonb_build_object('ok', false, 'code', 'not_paid', 'status', v.status);
end;
$function$;

CREATE OR REPLACE FUNCTION public.pay_tabs_close_guest(p_now timestamp with time zone DEFAULT now(), p_limit integer DEFAULT 200)
 RETURNS integer
 LANGUAGE plpgsql
 SECURITY DEFINER
 SET search_path TO 'public'
AS $function$
declare
  r record;
  v public.pay_tabs;
  v_n integer := 0;
begin
  for r in
    select id, consumer_id, place_id from public.pay_tabs
     where status = 'paying' and expires_at <= p_now
     order by expires_at
     limit p_limit
  loop
    perform public.wallet_lock(r.consumer_id, r.place_id);
    select * into v from public.pay_tabs where id = r.id for update;
    continue when v.expires_at > p_now;
    if public.pay_tab_guest_end(v.id, p_now) then
      v_n := v_n + 1;
    end if;
  end loop;
  return v_n;
end;
$function$;

CREATE OR REPLACE FUNCTION public.pay_tabs_follow_parts()
 RETURNS trigger
 LANGUAGE plpgsql
 SECURITY DEFINER
 SET search_path TO 'public'
AS $function$
begin
  if new.tab_id is null then
    return null;
  end if;
  if old.paid_at is null and new.paid_at is not null then
    -- The last part in flight went through: the tab is paid, unless cash is
    -- still owed (the waiter's Received or Verify pays it then).
    update public.pay_tabs t
       set status = 'paid', paid_at = new.paid_at, updated_at = now()
     where t.id = new.tab_id and t.status = 'paying'
       and not exists (select 1 from public.wallet_payments w
                        where w.tab_id = t.id and w.status in ('opening', 'open'))
       and (t.cash_bill_cents + t.cash_tip_cents = 0 or t.cash_received_cents is not null);
  elsif new.part = 'card' and old.status in ('opening', 'open') and new.status in ('failed', 'expired') then
    if not exists (select 1 from public.wallet_payments w where w.tab_id = new.tab_id and w.paid_at is not null) then
      -- Every other open part of the tab goes (its credit hold released).
      update public.wallet_payments
         set status = 'expired', stripe_error = coalesce(stripe_error, 'card_failed'), updated_at = now()
       where tab_id = new.tab_id and id <> new.id and status in ('opening', 'open');
      -- A guest tab is never billed again: it is cancelled, and the guest
      -- pays again from the form (the app keeps the amounts). MESITA-5456:
      -- every tab is a guest's; the waiter tab's re-bill leg is gone.
      update public.pay_tabs set status = 'cancelled', updated_at = now()
       where id = new.tab_id and status = 'paying';
    end if;
  end if;
  return null;
end;
$function$;

CREATE OR REPLACE FUNCTION public.wallet_card_held(p_payment_id uuid, p_now timestamp with time zone DEFAULT now(), p_window interval DEFAULT '00:10:00'::interval)
 RETURNS jsonb
 LANGUAGE plpgsql
 SECURITY DEFINER
 SET search_path TO 'public'
AS $function$
declare
  w public.wallet_payments;
  v public.pay_tabs;
begin
  select * into w from public.wallet_payments where id = p_payment_id;
  if not found or w.part is distinct from 'card' or w.tab_id is null then
    return jsonb_build_object('ok', false, 'code', 'not_found');
  end if;
  select * into v from public.pay_tabs where id = w.tab_id;
  perform public.wallet_lock(w.consumer_id, w.place_id);
  select * into v from public.pay_tabs where id = w.tab_id for update;
  select * into w from public.wallet_payments where id = p_payment_id for update;

  if w.status in ('opening', 'open') and v.status = 'paying'
     and v.verified_at is null and v.end_reason is null then
    if w.held_at is null then
      update public.wallet_payments set held_at = p_now, status = 'open', updated_at = now() where id = w.id;
      update public.pay_tabs set expires_at = p_now + p_window, updated_at = now() where id = v.id;
      update public.wallet_payments set expires_at = p_now + p_window, updated_at = now()
       where tab_id = v.id and part in ('outside', 'credit') and status in ('opening', 'open');
      raise log '[pay-tab] %', jsonb_build_object('tab_id', v.id, 'place_id', v.place_id, 'from', 'paying', 'to', 'held', 'reason', 'card_held');
      return jsonb_build_object('ok', true, 'decision', 'keep', 'tab_id', v.id, 'expires_at', p_now + p_window);
    end if;
    if v.signing_at is not null then
      return jsonb_build_object('ok', true, 'decision', 'capture', 'tab_id', v.id);
    end if;
    if v.expires_at > p_now then
      return jsonb_build_object('ok', true, 'decision', 'keep', 'tab_id', v.id, 'expires_at', v.expires_at);
    end if;
  end if;
  return jsonb_build_object('ok', true, 'decision', 'cancel', 'tab_id', v.id);
end;
$function$;
