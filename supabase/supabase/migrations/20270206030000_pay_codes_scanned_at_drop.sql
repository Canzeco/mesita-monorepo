-- MESITA-7338 — pay_codes.scanned_at, left behind by MESITA-6421. It was
-- written by pay_code_draft and read by pay_bill_open's scan-anchored
-- deadline; 20270128171300 dropped both uses and the four draft columns, not
-- this one. No SQL function, view, policy or code names it, and every row
-- holds null.
--
-- Rollback: alter table public.pay_codes add column scanned_at timestamptz;

-- contract-drop-ok: unused no function, Edge Function or app reads or writes it since MESITA-6421 (MESITA-7338)
alter table public.pay_codes drop column if exists scanned_at;
