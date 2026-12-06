-- MESITA-6261: drop app_feedback and place_reports.
--
-- Guest feedback left every app in MESITA-6254 (#6090): Settings › Send
-- feedback (app_feedback, MESITA-3029) and a place's three dots › Report
-- (place_reports, MESITA-2684/3024) are gone, with the four EFs that wrote
-- and read them and the admin page that listed them. Nothing reads or writes
-- either table any more; both were empty in the cloud on 2026-12-06.
--
-- contract-drop-ok: #6096 (the last delete went there; base names the tables only as KEPT labels)
drop table if exists public.app_feedback;
-- contract-drop-ok: #6096
drop table if exists public.place_reports;
