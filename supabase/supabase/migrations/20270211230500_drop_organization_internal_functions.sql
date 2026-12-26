-- MESITA-7820: the four organization-era functions left in schema internal go.
--
-- Organizations were removed in MESITA-7554/7556: 20270207200200 dropped the
-- trigger place_members_organization and 20270207200300 dropped the tables
-- public.organizations and public.organization_places with
-- public.organization_ensure(uuid). The four functions below stayed. Their
-- bodies read and write the two dropped tables, so a call raises 42P01; their
-- ACL is {postgres=X}; no trigger, policy, view, cron job, column default or
-- other function body names them (production catalog, 2026-12-25).
--
-- Functions hold no data. plpgsql keeps no dependency between them, so the
-- order (the caller first) is tidiness only.
--
-- Rollback: a follow-up migration re-creates them from their last
-- definitions: internal.place_members_organization() and
-- internal.organization_ensure(uuid) in 20270207110000,
-- internal.organization_seats_write(uuid, uuid, text, text) in 20270206130000
-- and internal.organization_lock(uuid) in 20270206190000 (line 229). They are
-- unusable without the dropped tables.

drop function if exists internal.place_members_organization();
drop function if exists internal.organization_seats_write(uuid, uuid, text, text);
drop function if exists internal.organization_ensure(uuid);
drop function if exists internal.organization_lock(uuid);
