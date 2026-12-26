-- MESITA-7890 and MESITA-7937: public.place_money_summary goes, and
-- public.wallet_payments.charge_amount_cents, which only it read, goes with it.
--
-- 1. place_money_summary(uuid, timestamptz, timestamptz, boolean, timestamptz,
--    uuid) answered eight results; its one caller, business-payments-get
--    (_shared/business/payments-page.ts), read two. #7690 gave those two their
--    own function, place_credits_balance (20270211232800), and moved the
--    caller. The deployed source of both functions that bundle payments-page.ts
--    was read before this landed: they call place_credits_balance.
--
-- 2. charge_amount_cents (MESITA-3545) held the waiter's bill of a payment that
--    paid a charge. Its writers went with 20261129230000_drop_guest_led_tab_sql.
--
-- Production, read-only, 2026-12-25:
--   * no other function body, view, policy, trigger, column default, index or
--     cron.job command names either; nothing depends on the function, and only
--     the CHECK wallet_payments_charge_amount_cents_check on the column;
--   * no function returns or takes the wallet_payments row type, or inserts
--     into the table without naming its columns;
--   * the column has no grant of its own and is in no publication;
--   * wallet_payments holds 0 rows, 0 with a charge_amount_cents. There is
--     nothing to copy, so there is no backup table; the block below stops the
--     migration if a value has appeared since.
--
-- Lock: a drop column rewrites nothing but takes ACCESS EXCLUSIVE on
-- wallet_payments; lock_timeout makes it fail rather than queue.
--
-- Rollback, in a follow-up migration, in this order:
--   alter table public.wallet_payments add column if not exists charge_amount_cents integer
--     constraint wallet_payments_charge_amount_cents_check
--     check (charge_amount_cents is null or charge_amount_cents > 0);
--   comment on column public.wallet_payments.charge_amount_cents is
--     'MESITA-3545: the waiter''s bill (place_charges.amount_cents) when this payment paid a charge; null otherwise. Kept on the payment because the charge row is swept after 24 hours.';
-- then place_money_summary, its live definition word for word (owner postgres,
-- ACL {postgres=X/postgres,service_role=X/postgres}):
--
--   CREATE OR REPLACE FUNCTION public.place_money_summary(p_place_id uuid, p_from timestamp with time zone, p_to timestamp with time zone, p_livemode boolean, p_before timestamp with time zone DEFAULT NULL::timestamp with time zone, p_before_id uuid DEFAULT NULL::uuid)
--    RETURNS jsonb
--    LANGUAGE plpgsql
--    STABLE SECURITY DEFINER
--    SET search_path TO 'pg_catalog', 'public', 'pg_temp'
--   AS $function$
--   declare
--     v_received bigint;
--     v_fee bigint;
--     v_tips bigint;
--     v_available bigint;
--     v_pending bigint;
--     v_share jsonb;
--     v_rows jsonb;
--     v_next jsonb;
--   begin
--     with pu as (
--       select amount_cents - refunded_cents as received, application_fee_cents - fee_refunded_cents as fee, 0 as tips
--         from public.wallet_purchases
--        where place_id = p_place_id and livemode = p_livemode and paid_at is not null
--          and created_at >= p_from and created_at < p_to
--     ), py as (
--       select card_cents - (refunded_cents - tip_refunded_cents)
--                + case when outside_cents > 0 and status not in ('refunded', 'needs_review') then outside_cents else 0 end
--                as received,
--              application_fee_cents - fee_refunded_cents as fee,
--              case when outside_cents > 0 or part = 'outside' then 0 else tip_cents - tip_refunded_cents end as tips
--         from public.wallet_payments
--        where place_id = p_place_id and livemode = p_livemode and paid_at is not null
--          and created_at >= p_from and created_at < p_to
--     ), al as (select * from pu union all select * from py)
--     select coalesce(sum(received), 0), coalesce(sum(fee), 0), coalesce(sum(tips), 0)
--       into v_received, v_fee, v_tips
--       from al;
--
--     select coalesce(sum(amount_cents) filter (where available_at <= now()), 0),
--            coalesce(sum(amount_cents) filter (where available_at > now()), 0)
--       into v_available, v_pending
--       from public.wallet_entries
--      -- MESITA-7123: what guests hold in the open Commerce account; the dated
--      -- figures and the rows stay the place's whole history.
--      where commerce_account_id = (select internal.commerce_account_open_id(p_place_id)) and livemode = p_livemode;
--
--     -- One bill per charge or bill: a bill's payment rows are one bill.
--     with bills as (
--       select coalesce(bill_id, id) as bill, bool_or(confirmed_by = 'waiter') as received
--         from public.wallet_payments
--        where place_id = p_place_id and livemode = p_livemode and paid_at is not null
--          and (charge_amount_cents is not null or bill_id is not null)
--          and created_at >= p_from and created_at < p_to
--        group by coalesce(bill_id, id)
--     )
--     select jsonb_build_object('received', count(*) filter (where received), 'total', count(*))
--       into v_share
--       from bills;
--
--     with r as (
--       select 'voucher'::text as kind, p.id, p.created_at, p.paid_at, p.status, p.voucher, null::text as ticket,
--              p.amount_cents as amount_cents, 0 as credit_cents, p.amount_cents as card_cents, 0 as tip_cents,
--              p.refunded_cents, p.consumer_id,
--              null::text as confirmed_by, 0 as outside_cents, null::integer as charge_amount_cents,
--              null::uuid as bill_id, null::text as part
--         from public.wallet_purchases p
--        where p.place_id = p_place_id and p.livemode = p_livemode and p.paid_at is not null
--          and p.created_at >= p_from and p.created_at < p_to
--       union all
--       select 'payment'::text, y.id, y.created_at, y.paid_at, y.status, null::text, y.ticket,
--              y.amount_cents + y.tip_cents, y.credit_cents, y.card_cents, y.tip_cents,
--              y.refunded_cents + y.credit_refunded_cents, y.consumer_id,
--              y.confirmed_by, y.outside_cents, y.charge_amount_cents,
--              y.bill_id, y.part
--         from public.wallet_payments y
--        where y.place_id = p_place_id and y.livemode = p_livemode and y.paid_at is not null
--          and y.created_at >= p_from and y.created_at < p_to
--     ), page as (
--       select r.* from r
--        where p_before is null
--           or r.created_at < p_before
--           or (p_before_id is not null and r.created_at = p_before and r.id < p_before_id)
--        order by r.created_at desc, r.id desc
--        limit 51
--     ), named as (
--       select page.*,
--              row_number() over (order by page.created_at desc, page.id desc) as n,
--              coalesce(nullif(btrim(c.full_name), ''), nullif(btrim(c.first_name), '')) as guest_name,
--              u.email as guest_email
--         from page
--         left join public.consumers c on c.id = page.consumer_id
--         left join auth.users u on u.id = page.consumer_id
--     )
--     select coalesce(jsonb_agg(jsonb_build_object(
--              'kind', kind, 'id', id, 'created_at', created_at, 'paid_at', paid_at, 'status', status,
--              'voucher', voucher, 'ticket', ticket, 'amount_cents', amount_cents, 'credit_cents', credit_cents,
--              'card_cents', card_cents, 'tip_cents', tip_cents, 'refunded_cents', refunded_cents,
--              'confirmed_by', confirmed_by, 'outside_cents', outside_cents, 'charge_amount_cents', charge_amount_cents,
--              'bill_id', bill_id, 'part', part,
--              'guest_name', guest_name, 'guest_email', guest_email)
--              order by created_at desc, id desc) filter (where n <= 50), '[]'::jsonb),
--            (select jsonb_build_object('created_at', x.created_at, 'id', x.id)
--               from named x where x.n = 50 and exists (select 1 from named y where y.n = 51))
--       into v_rows, v_next
--       from named;
--
--     return jsonb_build_object(
--       'received_cents', v_received, 'fee_cents', v_fee, 'tips_cents', v_tips,
--       'available_cents', v_available, 'pending_cents', v_pending,
--       'received_share', v_share,
--       'rows', v_rows, 'next', v_next);
--   end $function$;
--   revoke all on function public.place_money_summary(uuid, timestamptz, timestamptz, boolean, timestamptz, uuid) from public, anon, authenticated;
--   grant execute on function public.place_money_summary(uuid, timestamptz, timestamptz, boolean, timestamptz, uuid) to service_role;

do $lock$ begin
  perform set_config('lock_timeout', '3s', true);
end $lock$;

-- contract-drop-ok: #7690
drop function if exists public.place_money_summary(uuid, timestamptz, timestamptz, boolean, timestamptz, uuid);

do $$
declare
  v_kept boolean;
begin
  if exists (
    select 1 from pg_attribute
     where attrelid = 'public.wallet_payments'::regclass
       and attname = 'charge_amount_cents' and not attisdropped
  ) then
    execute 'select exists (select 1 from public.wallet_payments where charge_amount_cents is not null)' into v_kept;
    if v_kept then
      raise exception 'wallet_payments.charge_amount_cents holds a value: copy it to a backup table before the drop (MESITA-7937)';
    end if;
  end if;
end;
$$;

-- contract-drop-ok: unused no Edge Function names it; its writers went with 20261129230000 and its reader is dropped above
alter table public.wallet_payments drop column if exists charge_amount_cents;
