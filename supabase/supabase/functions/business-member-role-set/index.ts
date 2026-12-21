// Supabase Edge Function — business-member-role-set
//
// MESITA-6944. The owner (or Mesita staff) makes a member of the place's team
// an editor or a viewer. The owner's own seat never changes here: ownership
// moves only by handing the place over (business-owner-transfer).
//
// Body: { place_id: uuid, manager_id: uuid, role: "editor" | "viewer" }
// Response: { ok: true, role }
//   A member already in that role answers { ok: true, role } unchanged.
//   400 bad_role (or a bad place_id / manager_id, no code) · 403 owner_only ·
//   404 not_found (no access, or no such live member) · 500 with a request_id ·
//   409 cannot_change_owner | member_changed

import "jsr:@supabase/functions-js/edge-runtime.d.ts";
import { failWithRequestId, json, readJson, serveJson } from "../_shared/core/http.ts";
import { requireBusinessRequest } from "../_shared/core/request.ts";
import { isUuid } from "../_shared/places/place-id.ts";
import { canManage, ownerOnly, requirePlaceAccess } from "../_shared/business/place-access.ts";
import { recordTeamChange } from "../_shared/business/team-audit.ts";
import { setMemberRole } from "../_shared/business/place-managers.ts";

serveJson("business-member-role-set", async (req) => {
  const ctx = await requireBusinessRequest(req);
  if (ctx instanceof Response) return ctx;
  const { admin, user } = ctx;

  const bodyRes = await readJson<Record<string, unknown>>(req);
  if (!bodyRes.ok) return bodyRes.response;
  const { place_id: placeId, manager_id: managerId, role } = bodyRes.body;
  if (!isUuid(placeId)) return json({ ok: false, error: "place_id must be a Mesita place id" }, 400);
  if (!isUuid(managerId)) return json({ ok: false, error: "manager_id is required" }, 400);
  if (role !== "editor" && role !== "viewer") return json({ ok: false, code: "bad_role", error: "role must be editor or viewer" }, 400);

  const access = await requirePlaceAccess(admin, user, placeId);
  if (access instanceof Response) return access;
  if (!canManage(access.role)) return ownerOnly();

  const row = await admin.from("place_members").select("id, role").eq("id", managerId).eq("place_id", placeId)
    .is("revoked_at", null).maybeSingle();
  if (row.error) return failWithRequestId("business-member-role-set", "Couldn't change the role. Try again.", row.error, { step: "member_read" });
  if (!row.data) return json({ ok: false, code: "not_found", error: "Member not found" }, 404);
  const from = (row.data as { role: string }).role;
  if (from === "owner") {
    return json({ ok: false, code: "cannot_change_owner", error: "Make someone else the owner first" }, 409);
  }
  if (from === role) return json({ ok: true, role });

  const set = await setMemberRole(admin, managerId, placeId, role, new Date().toISOString());
  if (set.error) return failWithRequestId("business-member-role-set", "Couldn't change the role. Try again.", set.error, { step: "member_role" });
  // A handover between the read and this write made this member the owner.
  if (!set.data) return json({ ok: false, code: "member_changed", error: "This member changed. Reload the team and try again." }, 409);
  await recordTeamChange(admin, {
    source: "business-member-role-set",
    action: "member_role",
    placeId,
    actorId: user.id,
    actorRole: access.role,
    target: { manager_id: managerId, from, to: role },
  });
  return json({ ok: true, role });
});
