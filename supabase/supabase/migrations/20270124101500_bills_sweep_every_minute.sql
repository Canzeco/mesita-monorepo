-- MESITA-5720: no visit ticket stays open past its clock for more than a
-- minute. Pato, 2026-12-04 (Genesis E3, point 16): "A sweeper job closes any
-- checkout that is not in a final state after a few minutes."
--
-- The sweep rode the money settle tick (job settle-wallet, every 5 minutes),
-- so a ticket nobody was looking at could stay open up to 5 minutes past its
-- ten, longer behind a slow Stripe tick. It now has its own job:
--
--   sweep-bills   every minute → the Edge Function cron-bills-sweep, which
--                 ends every ticket past its clock (by the timer) and every
--                 ticket whose side went silent on its turn, through
--                 pay_bill_end. Nothing else.
--
-- Same shape and auth as settle-wallet (20261108010000): the vault's
-- scheduler_service_role_key and X-Internal-Caller: pg_cron. The request
-- times out at 50 s, under the interval.
--
-- This migration changes no table and no function. It lands a few minutes
-- before the function deploys, so a tick or two may 404; the next one sweeps
-- everything due. During that overlap the old settle tick may still sweep
-- too: pay_bill_end locks the ticket and answers `already` to the second
-- end, so nothing ends twice.
--
-- KILL SWITCH: select cron.unschedule('sweep-bills');
-- With the job off, a ticket still ends on either phone's poll and reads
-- cancelled past its clock; only a ticket with both phones gone waits, its
-- hold kept until the job is back. Turning it back on is the
-- cron.schedule('sweep-bills', ...) below, as written.

select cron.unschedule('sweep-bills')
where exists (select 1 from cron.job where jobname = 'sweep-bills');

select cron.schedule(
  'sweep-bills',
  '* * * * *',
  $$
  select net.http_post(
    url := 'https://yjalywfzdelacdzccpgb.supabase.co/functions/v1/cron-bills-sweep',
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
  if not exists (select 1 from cron.job where jobname = 'sweep-bills' and schedule = '* * * * *' and active) then
    raise exception 'MESITA-5720: the sweep-bills cron job is missing after apply';
  end if;
end $$;
