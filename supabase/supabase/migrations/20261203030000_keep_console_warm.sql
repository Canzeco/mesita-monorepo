-- MESITA-5468 — keep the consoles' first-load Edge Functions warm.
--
-- Measured 2026-12-02/03: Supabase drops every isolate ~200 s after it boots
-- (EarlyDrop), and a call that finds none waits ~430 ms before the runtime
-- even boots, on tiny and large functions alike, then runs its handler slower
-- while connections open. 40% of console calls were cold: p50 1182 ms cold vs
-- 204 ms warm. Trimming imports cannot fix a platform wait, so this job pings
-- the functions each console page loads first, every 30 s during Mexico City
-- business hours (07:00–01:59), so a click finds a live isolate.
--
-- The ping carries `x-mesita-warm: 1`; serveJson answers it with a 204 before
-- the handler (_shared/http.ts): no auth, no reads, nothing written.
-- Cost: 9 functions × 2 a minute × 19 h ≈ 20.5k invocations a day, ~615k a
-- month, inside the Pro plan's 2M.
-- Kill switch: select cron.unschedule('keep-console-warm');
select cron.unschedule('keep-console-warm')
where exists (select 1 from cron.job where jobname = 'keep-console-warm');

select cron.schedule(
  'keep-console-warm',
  '30 seconds',
  $$
  select net.http_post(
    url := 'https://yjalywfzdelacdzccpgb.supabase.co/functions/v1/' || fn,
    headers := jsonb_build_object(
      'Content-Type', 'application/json',
      'Authorization', 'Bearer ' || (
        select decrypted_secret from vault.decrypted_secrets
        where name = 'scheduler_service_role_key'
      ),
      'X-Internal-Caller', 'pg_cron',
      'x-mesita-warm', '1'
    ),
    body := '{}'::jsonb,
    timeout_milliseconds := 5000
  )
  from unnest(array[
    'business-web-get-identity',
    'business-web-get-place',
    'business-web-get-payments',
    'business-web-list-place-monitor',
    'admin-web-get-identity',
    'admin-web-get-config',
    'admin-web-list-credit-lines',
    'admin-web-list-money-issues',
    'admin-web-get-call-cost'
  ]) as fn
  where extract(hour from now() at time zone 'America/Mexico_City') not between 2 and 6;
  $$
);
