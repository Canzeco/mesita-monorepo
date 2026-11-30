-- MESITA-5241 — the old two-argument pay_bill_cancel is gone.
-- MESITA-5236 (20261129233000_visit_ticket_ten_minutes) moved every ending of a
-- visit ticket — either side's ✕, the timer, a silent side — onto
-- pay_bill_end, called through _shared/pay-bill.ts endTicket. The old function
-- stayed only so Edge Functions still on the old code could cancel during that
-- deploy window; every deployed function now calls pay_bill_end.
--
-- Rollback: the definition in 20261124200000_pay_handshake.sql.

drop function if exists public.pay_bill_cancel(uuid, uuid, timestamptz);
