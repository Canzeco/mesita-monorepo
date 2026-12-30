-- MESITA-8157 — the two Referrals jobs stop: the program is removed, and
-- cron-partner-transfers-sync leaves main with it, so its job would only fail
-- every 5 minutes and fill Money issues.
--
-- Read in production 2026-12-30: no code, no commission and no purchase with a
-- code exists. The tables and SQL functions are dropped by a later migration,
-- once nothing on main names them.
-- Rollback: the schedules in 20270126093500_partner_codes_roll.sql and
-- 20270126102300_db_cron_money_hardening.sql.

select cron.unschedule(jobname)
from cron.job
where jobname in ('sync-partner-transfers', 'partner-codes-roll');
