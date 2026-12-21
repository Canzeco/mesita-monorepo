-- MESITA-7556 — no organizations, step three: the contract half.
--
-- MESITA-7554 (PR #7300, live 2026-12-20) moved everything off organizations:
-- a place is its owner's, each place has its own team, handovers live in
-- place_handovers. No Edge Function and no other SQL function reads these
-- objects any more, so the two tables and the five functions go. Production
-- held one organization and one link row; both go with their tables.

-- contract-drop-ok: #7300
drop function if exists public.organization_ensure(uuid);
-- contract-drop-ok: #7300
drop function if exists public.organization_place_move(uuid, text, uuid, text, text);
-- contract-drop-ok: #7300
drop function if exists public.organization_place_move(uuid, text, uuid, text, text, boolean, bigint, text);
-- contract-drop-ok: #7300
drop function if exists public.organization_member_set(uuid, uuid, text, text);
-- contract-drop-ok: #7300
drop function if exists public.organization_join_decide(uuid, uuid, text, uuid, text);
-- contract-drop-ok: #7300
drop function if exists public.organization_place_close(uuid, uuid, uuid, text, boolean, text);

-- contract-drop-ok: #7300
drop table if exists public.organization_places;
-- contract-drop-ok: #7300
drop table if exists public.organizations;
