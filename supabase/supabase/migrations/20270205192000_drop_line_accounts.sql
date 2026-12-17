-- MESITA-7293: Mesita Line's guest lane is removed (MESITA-7292, Pato
-- 2026-12-17: "remove it. its zombie now"). Its accounts by number go with it:
-- nothing in main reads or writes consumers.line_phone or calls
-- consumer_line_claim since #7067 (contract-drops, MESITA-5427). Production
-- held 0 rows with line_phone set on 2026-12-17.
--
-- Rollback: re-run 20270205100000_line_accounts.sql.

drop function if exists public.consumer_line_claim(uuid, text);
drop index if exists public.consumers_line_phone_key;
alter table public.consumers drop column if exists line_phone;
