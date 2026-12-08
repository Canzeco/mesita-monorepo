-- MESITA-6306 — waiter codes go for good, step 2 of 2 (Pato, 2026-12-02 and
-- again 2026-12-07). Step 1 (MESITA-6304, #6148, live since 2026-12-08) took
-- every Edge Function and screen off them; now the schema follows:
--
--   1. place_visit_rows loses its last column, waiter_name, and
--      place_monitor_list its `waiter_name` key and the joins to the codes.
--      A `returns table` cannot shrink in place, so place_visit_rows is
--      dropped and recreated with every other column in the same order.
--      Bodies copied from 20270126092100_monitor_visit_waiter.sql (the live
--      functions); only the waiter parts are gone.
--   2. The cancel reason wrong_code_limit leaves ticket_visit_cancel_reasons()
--      (the list pay_bills_cancel_reason_known checks); no bill holds it.
--   3. Drops: waiter_code_save, waiter_code_check, waiter_code_bills,
--      internal.waiter_codes_on(), pay_bills.waiter_code_id and code_tries
--      (with their index), and the table place_waiter_codes.
--
-- Cloud before: no code, no bill with one, the flag never on.
-- Rollback: re-run 20270126090600, 20270126092100, 20270126093300 and
-- 20270126094700's internal.waiter_codes_on(), and 20270126091600's list.
--
-- contract-drop-ok: #6148

do $lock$ begin
  perform set_config('lock_timeout', '20s', true);
end $lock$;

-- ━━━ 2 ━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━
do $guard$ begin
  if exists (select 1 from public.pay_bills where cancel_reason = 'wrong_code_limit') then
    raise exception 'a bill holds wrong_code_limit';
  end if;
end $guard$;

create or replace function public.ticket_visit_cancel_reasons()
returns text[] language sql immutable set search_path = public as $$
  select array[
    'not_my_bill', 'guest_cancelled', 'waiter_cancelled', 'timed_out', 'guest_disconnected',
    'waiter_disconnected', 'closed',
    'not_same_person', 'wrong_amount', 'guest_left', 'technical_problem', 'guest_asked', 'other'
  ]::text[]
$$;

-- ━━━ 1 ━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━
drop function if exists public.place_visit_rows(uuid, boolean);
create function public.place_visit_rows(p_place_id uuid, p_livemode boolean)
returns table(id uuid, consumer_id uuid, at timestamptz, status text, bill_cents integer, tip_cents integer,
              credit_cents integer, cash_bill_cents integer, cash_tip_cents integer, card_bill_cents integer,
              card_tip_cents integer, ticket text, refunded_cents bigint, ticket_status text)
language sql stable security definer set search_path = public as $$
  select b.id, b.consumer_id, coalesce(b.paid_at, b.created_at), b.status, b.bill_cents, b.tip_cents,
         coalesce(b.credit_cents, 0),
         case when b.tender = 'cash' then coalesce(b.cash_cents, 0) - b.tip_cents else 0 end,
         case when b.tender = 'cash' then b.tip_cents else 0 end,
         case when b.tender = 'card' then coalesce(b.card_cents, 0) - b.tip_cents else 0 end,
         case when b.tender = 'card' then b.tip_cents else 0 end,
         b.ticket,
         (select coalesce(sum(p.refunded_cents + p.credit_refunded_cents), 0)::bigint
            from public.wallet_payments p where p.bill_id = b.id and p.paid_at is not null),
         public.ticket_visit_status(b.status)
    from public.pay_bills b
   where b.place_id = p_place_id and b.livemode = p_livemode and b.status = 'paid'
$$;

revoke all on function public.place_visit_rows(uuid, boolean) from public, anon, authenticated;
grant execute on function public.place_visit_rows(uuid, boolean) to service_role;

-- ━━━ 2 ━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━
-- Business › Monitor: a visit's cashback and payments follow the bill. Visits,
-- vouchers and gifts carry `ticket_status`, the catalog's key; a visit also
-- `cancel_reason`, set when it is Cancelled (the stored reason, MESITA-5702),
-- and `cancel_note` (MESITA-5799).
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
             'ticket_status', t.ticket_status,
             'cancel_reason', null,
             'cancel_note', null,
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
             'ticket_status', public.ticket_visit_status(st.state),
             'cancel_reason', public.ticket_visit_cancel_reason(st.state, pb.ended_by, pb.left_by, pb.not_mine, pb.cancel_reason),
             -- MESITA-5799: the waiter's note on the cancel.
             'cancel_note', pb.cancel_note,
             'bill_cents', pb.bill_cents,
             'tip_cents', pb.tip_cents,
             'ended_by', pb.ended_by,
             'left_by', pb.left_by,
             'not_mine', pb.not_mine),
           '[]'::jsonb
      from public.pay_bills pb
           -- The bill's state as billState() reads it (_shared/bills/pay-bill.ts,
           -- MESITA-5543) for the rows this branch lists: a bill somebody ended
           -- is over whatever step its status column still holds.
           cross join lateral (
             select case
                      when pb.status = 'paid' then 'paid'
                      when pb.status = 'accepted' and pb.charging_at is not null then 'accepted'
                      when pb.ended_by = 'timer' or pb.status = 'expired' then 'expired'
                      else 'cancelled'
                    end as state) st
     where p_kind = 'visits'
       and pb.place_id = p_place_id and pb.livemode = p_livemode
       and (pb.ended_by is not null or pb.left_by is not null or pb.not_mine
            or pb.status in ('cancelled', 'expired'))
    union all
    -- Vouchers: paid prepayments.
    select v.id, v.paid_at, 0, v.consumer_id, null::uuid,
           jsonb_build_object(
             'status', v.status,
             -- Paid, bonus pending until the purchase's bonus entry lands.
             'ticket_status', public.ticket_voucher_status(
               v.status, v.dispute_status, v.paid_at,
               (select max(e.available_at) from public.wallet_entries e
                 where e.purchase_id = v.id and e.kind = 'bonus'),
               now()),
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
             'ticket_status', public.ticket_gift_status(g.status),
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

revoke all on function public.place_monitor_list(uuid, boolean, text, text, uuid, jsonb) from public, anon, authenticated;
grant execute on function public.place_monitor_list(uuid, boolean, text, text, uuid, jsonb) to service_role;

-- ━━━ 3 ━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━
drop function if exists public.waiter_code_save(uuid, uuid, text, text, boolean, uuid);
drop function if exists public.waiter_code_check(uuid, uuid, text, integer, timestamptz);
drop function if exists public.waiter_code_bills(uuid, uuid[], timestamptz);
drop function if exists internal.waiter_codes_on();

alter table public.pay_bills
  drop column if exists waiter_code_id,
  drop column if exists code_tries;

drop table if exists public.place_waiter_codes;

-- Nothing left may name what went.
do $$
declare
  v text;
begin
  select string_agg(n.nspname || '.' || p.proname, ', ') into v
    from pg_proc p join pg_namespace n on n.oid = p.pronamespace
   where n.nspname in ('public', 'internal')
     and p.prosrc ~ 'place_waiter_codes|waiter_code_id|code_tries|waiter_codes_on|wrong_code_limit';
  if v is not null then raise exception 'waiter code refs left in: %', v; end if;
end;
$$;
