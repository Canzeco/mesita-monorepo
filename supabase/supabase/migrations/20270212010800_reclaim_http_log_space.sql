-- MESITA-8212: give back the empty space in pg_net's response log.
--
-- net._http_response keeps the answers to scheduled HTTP calls for 6 hours. On
-- 2026-12-30 it held 7,291 rows, 8 MB of data, in a file of 821 MB: most of the
-- database's 1,012 MB. The rest is space old rows left, which a plain delete
-- never returns.
--
-- The one reader is internal.cron_http_failures_scan (Admin › Money issues),
-- every 5 minutes. It runs here first, so a failed call logged since its last
-- run is listed before the log is emptied. Its findings live in
-- wallet_reconcile_findings, which this does not touch.
--
-- The lock is a moment long; if something holds the table for 5 s the migration
-- fails whole and nothing changes. The table is Supabase's: where this role may
-- not truncate it (a local replay), there is no space to give back either.
--
-- Rollback: none needed; the log refills within 6 hours.

do $$
begin
  if to_regclass('net._http_response') is not null
     and has_table_privilege('net._http_response', 'TRUNCATE') then
    perform internal.cron_http_failures_scan();
    set local lock_timeout = '5s';
    truncate table net._http_response;
  end if;
end $$;
