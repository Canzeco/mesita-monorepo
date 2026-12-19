// Supabase Edge Function — business-owner-transfer
//
// MESITA-3120. Mesita staff make one of the place's live
// editors or viewers (MESITA-6944) its owner; the old owner stays on as an
// editor. One owner per place
// holds throughout (place_transfer_owner, under the place lock).
//
// Body: { place_id: uuid, manager_id: uuid }
// Response: { ok: true }   400 a bad place_id or manager_id · 409 not_an_editor
//   (not a live member of this place's team) · 403 owner_only, or staff_only for
//   an owner: they hand over the whole organization, and the other person
//   accepts (business-organization-handover, MESITA-7447) · 404 not_found
//   (no access to the place) · 500 the transfer failed

import "jsr:@supabase/functions-js/edge-runtime.d.ts";
import { json, readJson, serveJson } from "../_shared/core/http.ts";
import { requireBusinessRequest } from "../_shared/core/request.ts";
import { isUuid } from "../_shared/places/place-id.ts";
import { canManage, ownerOnly, requirePlaceAccess } from "../_shared/business/place-access.ts";
import { recordTeamChange } from "../_shared/business/team-audit.ts";
import { readOutcome } from "../_shared/core/rpc-outcome.ts";

serveJson("business-owner-transfer", async (req) => {
  const ctx = await requireBusinessRequest(req);
  if (ctx instanceof Response) return ctx;
  const { admin, user } = ctx;

  const bodyRes = await readJson<Record<string, unknown>>(req);
  if (!bodyRes.ok) return bodyRes.response;
  const { place_id: placeId, manager_id: managerId } = bodyRes.body;
  if (!isUuid(placeId) || !isUuid(managerId)) return json({ ok: false, error: "place_id and manager_id are required" }, 400);

  const access = await requirePlaceAccess(admin, user, placeId);
  if (access instanceof Response) return access;
  if (!canManage(access.role)) return ownerOnly();
  if (access.role !== "superadmin") {
    return json({ ok: false, code: "staff_only", error: "Hand over the whole organization on the Mesita Business website" }, 403);
  }

  const { data, error } = await admin.rpc("place_transfer_owner", { p_place_id: placeId, p_to_manager_id: managerId });
  if (error) return json({ ok: false, error: error.message }, 500);
  if (!readOutcome(data).ok) return json({ ok: false, code: "not_an_editor", error: "Only a member of the team can become the owner" }, 409);
  await recordTeamChange(admin, {
    source: "business-owner-transfer",
    action: "owner_transfer",
    placeId,
    actorId: user.id,
    actorRole: access.role,
    target: { manager_id: managerId },
  });
  return json({ ok: true });
});
