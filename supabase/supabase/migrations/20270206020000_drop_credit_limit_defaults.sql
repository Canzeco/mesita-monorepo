-- MESITA-7337 — public.credit_limit_defaults has no reader or writer: no SQL
-- function, view, policy or foreign key names it (live query), and neither
-- do the Edge Functions, apps, render or scripts (20270128113700 already
-- said so). Its tier reader was replaced long ago.
--
-- The 10 rows it held, written by a migration on 2026-12-08, for a rebuild
-- (currency, limit_cents): brl 5000000 · cad 1500000 · clp 1000000000 ·
-- cop 4000000000 · eur 1000000 · gbp 800000 · jpy 150000000 · mxn 10000000 ·
-- pen 3500000 · usd 1000000.

-- Its admin_reset_preserve row goes with it (schema_invariants: every row
-- names a live table).
delete from public.admin_reset_preserve where table_name = 'credit_limit_defaults';

-- contract-drop-ok: unused no function, Edge Function or app reads or writes it (MESITA-7337)
drop table if exists public.credit_limit_defaults;
