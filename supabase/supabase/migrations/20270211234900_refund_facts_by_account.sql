-- MESITA-8053: a place that ended its Merchant account reads each guest's
-- refund on Business > Payments. commerce_refund_facts takes one more
-- defaulted argument, p_commerce_account_id, so that read asks for one
-- account's refunds; every caller before this names the first five and gets
-- the rows it always got.
--
-- No data is lost: one function is replaced, no table or column is touched.
-- Undo: drop this function and run section 3 of
-- 20270205001500_refund_not_recovered.sql again.

drop function public.commerce_refund_facts(boolean, uuid, uuid, integer, integer);
create function public.commerce_refund_facts(
  p_livemode boolean,
  p_consumer_id uuid default null,
  p_refund_id uuid default null,
  p_limit integer default 500,
  p_offset integer default 0,
  p_commerce_account_id uuid default null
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
   not_recovered_at timestamptz,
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
         a.terminated_at, a.status, a.not_recovered_at, d.paid_at, d.available_on,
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
     and (p_commerce_account_id is null or r.commerce_account_id = p_commerce_account_id)
   order by a.terminated_at desc, r.id
   limit least(greatest(coalesce(p_limit, 500), 1), 1000) offset greatest(coalesce(p_offset, 0), 0);
$function$;
revoke all on function public.commerce_refund_facts(boolean, uuid, uuid, integer, integer, uuid) from public, anon, authenticated;
grant execute on function public.commerce_refund_facts(boolean, uuid, uuid, integer, integer, uuid) to service_role;
comment on function public.commerce_refund_facts(boolean, uuid, uuid, integer, integer, uuid) is
  'MESITA-7131: every refund above zero in one Stripe mode (of one guest, one refund, or one ended account: MESITA-8053), with what its state is worked out from: its account''s status and whether staff said the debt could not be recovered (MESITA-7180), the payment that counts, the guest''s payee and the last payout. The state is refundState (_shared/refunds/refund.ts), never stored. Newest end first. consumer_id null: the sender of an unclaimed gift is gone.';
