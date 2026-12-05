-- MESITA-5768: partner commissions reach the partner. Pato, 2026-12-04
-- (Genesis I1, I3, point 20): "The partner's 30% is transferred to their
-- Stripe account immediately."
--
-- Each settle path (Premier's settleRefillPurchase, the place-creation
-- payment's moves) records a purchase's commission and transfers it at once
-- (_shared/partners/commission.ts). This job is the net under them:
--
--   sync-partner-transfers   every 5 minutes → the Edge Function
--                            cron-partner-transfers-sync, which records the
--                            commission a settle path missed, retries every
--                            pending transfer (a partner whose account was
--                            not ready, a transfer Stripe refused for now)
--                            and voids a commission whose payment refunded.
--
-- Same shape and auth as sync-premier and sync-place-creates: the vault's
-- scheduler_service_role_key and X-Internal-Caller: pg_cron. The request
-- times out at 50 s, under the interval. Behind genesis_partners: off, the
-- function reads the flag and stops.
--
-- This migration changes no table and no function. It lands a few minutes
-- before the function deploys, so a tick or two may 404; the next one does
-- the work. Idempotent: the job is unscheduled first when it exists.
--
-- KILL SWITCH: select cron.unschedule('sync-partner-transfers');
-- With the job off, a commission still records and transfers on its settle
-- path; only one that failed there waits until the job is back.

select cron.unschedule('sync-partner-transfers')
where exists (select 1 from cron.job where jobname = 'sync-partner-transfers');

select cron.schedule(
  'sync-partner-transfers',
  '*/5 * * * *',
  $$
  select net.http_post(
    url := 'https://yjalywfzdelacdzccpgb.supabase.co/functions/v1/cron-partner-transfers-sync',
    headers := jsonb_build_object(
      'Content-Type', 'application/json',
      'Authorization', 'Bearer ' || (
        select decrypted_secret from vault.decrypted_secrets
        where name = 'scheduler_service_role_key'
      ),
      'X-Internal-Caller', 'pg_cron'
    ),
    body := '{}'::jsonb,
    timeout_milliseconds := 50000
  );
  $$
);

do $$
begin
  if not exists (select 1 from cron.job where jobname = 'sync-partner-transfers' and schedule = '*/5 * * * *' and active) then
    raise exception 'MESITA-5768: the sync-partner-transfers cron job is missing after apply';
  end if;
end $$;
