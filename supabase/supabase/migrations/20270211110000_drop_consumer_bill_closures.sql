-- MESITA-7633 — the last table of the dormant guest auto-suspension.
--
-- MESITA-7614 (#7380) stopped the account close counting consumer_bill_closures
-- as history and is deployed. Nothing reads or writes it; production held 0
-- rows when this was written (checked 2026-12-21).

-- contract-drop-ok: #7380
drop table if exists public.consumer_bill_closures;
