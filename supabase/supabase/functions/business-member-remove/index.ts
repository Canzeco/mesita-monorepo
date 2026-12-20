// Supabase Edge Function — business-member-remove
//
// MESITA-3120. The owner (or Mesita staff) removes an editor or a viewer
// (MESITA-6944) from a place, or
// cancels an open invite. The owner is never removed here: hand the place
// over first (business-owner-transfer).
//
// Body: { place_id: uuid, manager_id?: uuid, invite_id?: uuid }  exactly one
//   of manager_id or invite_id (none, or both, is 400)
// Response: { ok: true }   409 cannot_remove_owner | member_changed · 403 owner_only ·
//   404 not_found (no access, no such live member or open invite) · 500 with
//   a request_id

import "jsr:@supabase/functions-js/edge-runtime.d.ts";
import { failWithRequestId, json, readJson, serveJson } from "../_shared/core/http.ts";
import { requireBusinessRequest } from "../_shared/core/request.ts";
import { isUuid } from "../_shared/places/place-id.ts";
import { canManage, ownerOnly, requirePlaceAccess } from "../_shared/business/place-access.ts";
import { recordTeamChange } from "../_shared/business/team-audit.ts";
import { revokeMember } from "../_shared/business/place-managers.ts";
import { revokeInvite } from "../_shared/business/place-invites.ts";

serveJson("business-member-remove", async (req) => {
  const ctx = await requireBusinessRequest(req);
  if (ctx instanceof Response) return ctx;
  const { admin, user } = ctx;

  const bodyRes = await readJson<Record<string, unknown>>(req);
  if (!bodyRes.ok) return bodyRes.response;
  const { place_id: placeId, manager_id: managerId, invite_id: inviteId } = bodyRes.body;
  if (!isUuid(placeId)) return json({ ok: false, error: "place_id must be a Mesita place id" }, 400);
  if (!isUuid(managerId) && !isUuid(inviteId)) return json({ ok: false, error: "manager_id or invite_id is required" }, 400);
  if (managerId != null && inviteId != null) return json({ ok: false, error: "Send manager_id or invite_id, not both" }, 400);

  const access = await requirePlaceAccess(admin, user, placeId);
  if (access instanceof Response) return access;
  if (!canManage(access.role)) return ownerOnly();
  const now = new Date().toISOString();

  if (isUuid(inviteId)) {
    const { data, error } = await revokeInvite(admin, inviteId, placeId, now);
    if (error) return failWithRequestId("business-member-remove", "Couldn't remove the invite. Try again.", error, { step: "invite_revoke" });
    if (!data) return json({ ok: false, code: "not_found", error: "Invite not found" }, 404);
    await recordTeamChange(admin, {
      source: "business-member-remove",
      action: "invite_cancel",
      placeId,
      actorId: user.id,
      actorRole: access.role,
      target: { invite_id: inviteId },
    });
    return json({ ok: true });
  }

  const row = await admin.from("place_members").select("id, role").eq("id", managerId).eq("place_id", placeId)
    .is("revoked_at", null).maybeSingle();
  if (row.error) return failWithRequestId("business-member-remove", "Couldn't remove the member. Try again.", row.error, { step: "member_read" });
  if (!row.data) return json({ ok: false, code: "not_found", error: "Member not found" }, 404);
  if ((row.data as { role: string }).role === "owner") {
    return json({ ok: false, code: "cannot_remove_owner", error: "Make someone else the owner first" }, 409);
  }
  const revoked = await revokeMember(admin, managerId as string, placeId, user.emailLower ?? user.id, now);
  if (revoked.error) return failWithRequestId("business-member-remove", "Couldn't remove the member. Try again.", revoked.error, { step: "member_revoke" });
  // The read above and this write are not under one lock: a handover in
  // between made this member the owner (or another remove got there first).
  if (!revoked.data) return json({ ok: false, code: "member_changed", error: "This member changed. Reload the team and try again." }, 409);
  await recordTeamChange(admin, {
    source: "business-member-remove",
    action: "member_remove",
    placeId,
    actorId: user.id,
    actorRole: access.role,
    target: { manager_id: managerId },
  });
  return json({ ok: true });
});
