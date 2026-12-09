-- MESITA-6478 — the weekly adds alarm (pricing plan step 3, F3).
--
-- Job `alarm-adds`, Mondays 15:05 UTC: pg_cron calls cron-adds-alarm, which
-- counts places added in the last 14 days against the 4 weeks before and
-- files a Linear issue for Pato when adds fell by more than half. With no
-- LINEAR_API_KEY in the EF secrets it files nothing, logs the numbers and
-- answers 503, which cron_http_failures_scan lists (fails closed).
--
-- KILL SWITCH: select cron.unschedule('alarm-adds');
-- Additive and idempotent: one job, replaced if it exists.

select cron.unschedule('alarm-adds')
where exists (select 1 from cron.job where jobname = 'alarm-adds');

select cron.schedule(
  'alarm-adds',
  '5 15 * * 1',
  $$
  select net.http_post(
    url := 'https://yjalywfzdelacdzccpgb.supabase.co/functions/v1/cron-adds-alarm',
    headers := jsonb_build_object(
      'Content-Type', 'application/json',
      'Authorization', 'Bearer ' || (
        select decrypted_secret from vault.decrypted_secrets
        where name = 'scheduler_service_role_key'
      ),
      'X-Internal-Caller', 'pg_cron'
    ),
    body := '{}'::jsonb,
    timeout_milliseconds := 30000
  );
  $$
);
