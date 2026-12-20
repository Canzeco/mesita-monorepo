-- MESITA-7472 — the drops MESITA-7469 owed. An organization is never handed
-- over, deleted or given a logo since PR #7239, whose deploy is live: nothing
-- calls these functions or reads these columns (contract-drops, MESITA-5427).
-- Every row holds null in the three columns.
--
-- Rollback: re-create the four functions as 20270206130000 and 20270206190000
--           left them, add the columns back (handover_to uuid references
--           consumers(id), handover_at timestamptz, logo_url text) and the
--           index organizations_handover_to_idx.

-- contract-drop-ok: #7239
drop function public.organization_handover(uuid, text, uuid, uuid);
-- contract-drop-ok: #7239
drop function internal.organization_owner_move(uuid, uuid[], uuid);
-- contract-drop-ok: #7239
drop function public.organization_delete(uuid, uuid);
-- contract-drop-ok: #7239
drop function public.organization_save(uuid, uuid, text, uuid[], jsonb, text);

-- contract-drop-ok: #7239
drop index public.organizations_handover_to_idx;
-- contract-drop-ok: #7239
alter table public.organizations drop column handover_to;
-- contract-drop-ok: #7239
alter table public.organizations drop column handover_at;
-- contract-drop-ok: #7239
alter table public.organizations drop column logo_url;
