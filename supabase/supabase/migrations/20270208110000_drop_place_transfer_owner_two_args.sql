-- MESITA-7479 — drop the old 2-argument place_transfer_owner(uuid, uuid).
-- 20270207150000_staff_transfer.sql (MESITA-7480) kept it for the deploy
-- window, answering only {ok: false, code: 'retry'}. The deployed
-- business-owner-transfer calls the 5-argument form
-- (p_place_id, p_to_manager_id, p_actor, p_by, p_livemode), read 2026-12-20.
--
-- Rollback: re-create the 2-argument form as 20270207150000 left it.

-- contract-drop-ok: unused only the 2-argument overload goes; main's owner-transfer.ts calls the 5-argument form, which stays (deployed version 124 read 2026-12-20)
drop function if exists public.place_transfer_owner(uuid, uuid);
