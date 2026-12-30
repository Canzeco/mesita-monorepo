-- MESITA-8208: the four Referrals tables go (the program was removed
-- 2026-12-30, MESITA-8157, and never used).
--
-- Read in production on 2026-12-30: partner_codes, partner_commissions and
-- place_partner_codes are empty. partners holds one row, from 2026-12-11: a
-- member who opened the page before the program ended, with no code and no
-- commission. It carries an id, the member's id and a date, nothing else. No
-- function names any of them since the migration before this one.
--
-- The limit on code checks goes with them; its functions left in MESITA-8157.
--
-- Rollback: a follow-up migration that creates them again, empty.

drop table if exists public.partner_commissions;
-- contract-drop-ok: unused no function queries it; place-create-checkout answers a key of that name, always false, for older phones
drop table if exists public.partner_codes;
drop table if exists public.place_partner_codes;
-- contract-drop-ok: unused no function queries it; the word on base is an answer key (commerces-list), a parameter name (area-pipeline, map-list) and a note (delete-history-free)
drop table if exists public.partners;

delete from public.app_limits where key = 'partner_code_checks_per_session';

-- Its switch, off since 20270205120000 and read by no code.
update public.app_config set feature_flags = feature_flags - 'genesis_partners'
 where feature_flags ? 'genesis_partners';
