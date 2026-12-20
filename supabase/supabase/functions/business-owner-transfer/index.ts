// Supabase Edge Function — business-owner-transfer
//
// MESITA-3120, MESITA-7480. Mesita staff make one of the place's live editors
// or viewers (MESITA-6944) its owner, at once. It ends the way a move does:
// the old owner and everyone else with a seat there lose it, open invites and
// join requests end, the place goes to the new owner's organization, and
// place_owner_changes keeps the guest credit it carried. Allowed while guests
// hold credit and while the place is Closing: an owner cannot move those. The
// old owner and each person whose seat ended are emailed.
//
// Body: { place_id: uuid, manager_id: uuid }
// Response: { ok: true, already, owed_cents, currency } (`already`: they were
//     made the owner by a call before this one)
//   400 a bad place_id or manager_id
//   403 owner_only, or staff_only for an owner: they offer the place to
//     another person, who accepts (business-organization-place-move)
//   404 not_found (no access to the place)
//   409 not_an_editor (not a live member of this place's team)
//     | in_flight (a payment is on its way)
//   500 with a request_id: the change may or may not be written

import "jsr:@supabase/functions-js/edge-runtime.d.ts";
import { json, readJson, serveJson } from "../_shared/core/http.ts";
import { requireBusinessRequest } from "../_shared/core/request.ts";
import { isUuid } from "../_shared/places/place-id.ts";
import { canManage, ownerOnly, requirePlaceAccess } from "../_shared/business/place-access.ts";
import { transferPlaceOwner } from "../_shared/business/owner-transfer.ts";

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
    return json({ ok: false, code: "staff_only", error: "Move the place to another person on its Organization page" }, 403);
  }

  return await transferPlaceOwner({ admin, user, role: access.role }, { placeId, managerId });
});
