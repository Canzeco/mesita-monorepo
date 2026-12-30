-- MESITA-8198 (Pato, 2026-12-30: "just analyze code and delete gradually, small
-- migrations"): the two functions of the card path for bills go. No card pays
-- a bill since MESITA-8096 (20270212000300), which left them to be dropped
-- once no deployed function named them.
--
-- Proved read-only on production the same day: no function body, trigger,
-- cron job, constraint or policy names either; no Edge Function on main does.
-- pay_bill_accept_card only answered card_off. pay_bill_card_request stays:
-- pay_bill_accept uses it.
--
-- Rollback: a follow-up migration that creates both again from
-- 20270212000300_no_card_pays_a_bill.sql (accept_card) and the newest earlier
-- migration that defines pay_bill_card_failed, service_role only.

drop function if exists public.pay_bill_accept_card(uuid, uuid, integer, text, text, timestamptz, boolean);
drop function if exists public.pay_bill_card_failed(uuid, uuid, text, timestamptz);
