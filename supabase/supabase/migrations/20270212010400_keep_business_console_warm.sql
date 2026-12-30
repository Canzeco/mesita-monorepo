-- MESITA-8204: keep-console-warm pings the four functions the Business console
-- opens with, no longer the five of Admin.
--
-- Read in production on 2026-12-30: nine functions, twice a minute, 19 hours a
-- day, about 20,500 calls a day, two thirds of every Edge Function call. Admin
-- is staff only; its pages pay a cold start (about a second, MESITA-5468) after
-- a few idle minutes. Places keep the fast console. The job, its hours and its
-- 30 seconds stay: an isolate dies about 200 seconds after it boots, used or
-- not, so a slower ping leaves a cold gap.
--
-- Kill switch: select cron.unschedule('keep-console-warm');
-- Rollback: a follow-up migration with the five admin names back in the array.

select cron.schedule(
  'keep-console-warm',
  '30 seconds',
  $$
  select internal.cron_http_post(job := 'keep-console-warm',
    url := (select decrypted_secret from vault.decrypted_secrets where name = 'project_url') || '/functions/v1/' || fn,
    headers := jsonb_build_object(
      'Content-Type', 'application/json',
      'Authorization', 'Bearer ' || (
        select decrypted_secret from vault.decrypted_secrets where name in ('anon_key', 'scheduler_service_role_key') order by (name = 'anon_key') desc limit 1
      ),
      'x-mesita-warm', '1'
    ),
    body := '{}'::jsonb,
    timeout_milliseconds := 5000
  )
  from unnest(array[
    'business-identity-get',
    'business-place-get',
    'business-payments-get',
    'business-place-monitor-list'
  ]) as fn
  where extract(hour from now() at time zone 'America/Mexico_City') not between 2 and 6;
  $$
);
