-- MESITA-5418: fee billing off. Pato, 2026-12-01: "Turn it off." Mesita sends
-- no fee invoice and never turns a place's card payments or vouchers off for
-- one. Charges stay direct with no application fee, so until the Stripe
-- Mexico platform (MESITA-5077) lets Stripe take the fee at the charge, the
-- place keeps 100% and Mesita collects nothing.
--
--   1. The hourly bill-fees job is unscheduled: no new invoice is claimed.
--   2. Every unpaid invoice row (draft, open, uncollectible) is void, so no
--      "invoice unpaid" banner shows. A sandbox-only open invoice existed at
--      the time; Stripe's own copy is left alone (test mode, nothing charged).
--   3. Every fee_hold is cleared.
--
-- Turning it back on is select cron.schedule('bill-fees', ...) as in
-- 20261109103200_fee_billing.sql; rows keep accruing application_fee_cents
-- unbilled, so a restart would bill the backlog: decide that then.

select cron.unschedule('bill-fees')
where exists (select 1 from cron.job where jobname = 'bill-fees');

update public.place_fee_invoices
   set status = 'void', updated_at = now()
 where status in ('draft', 'open', 'uncollectible');

update public.place_payment_accounts
   set fee_hold = false, fee_hold_at = null
 where fee_hold;

do $$
begin
  if exists (select 1 from cron.job where jobname = 'bill-fees') then
    raise exception 'MESITA-5418: bill-fees is still scheduled';
  end if;
  if exists (select 1 from public.place_payment_accounts where fee_hold) then
    raise exception 'MESITA-5418: a fee_hold survived';
  end if;
end $$;
