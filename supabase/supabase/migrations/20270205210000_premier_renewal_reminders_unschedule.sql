-- MESITA-7310 (MESITA-7304 step 2a) — the Premier renewal reminder's daily
-- job stops: cron-premier-renewal-reminders left main with the rest of the
-- subscription path (MESITA-6696). premier_subscriptions is off and empty,
-- so the job had nothing to remind.
--
-- Its tables and premier_renewal_remind() are dropped with the schema
-- (MESITA-7304 step 3), once no function on main names them.
-- Rollback: the schedule in 20270128244000_premier_renewal_reminders.sql.

select cron.unschedule('remind-premier-renewals')
where exists (select 1 from cron.job where jobname = 'remind-premier-renewals');
