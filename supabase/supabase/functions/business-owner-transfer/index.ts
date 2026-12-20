// Supabase Edge Function — business-owner-transfer
//
// MESITA-3120, MESITA-7481. Mesita staff make one of the place's live editors
// or viewers its owner, at once: for an owner who cannot be reached, and the
// only way a place whose guests hold credit changes owner. As in a move, every
// other seat there ends (the old owner's too), with its open invites, waiting
// requests, a pending offer and Closing, and place_owner_changes keeps the
// guest credit it carried (place_transfer_owner, one transaction under the
// place lock). The old owner and everyone whose seat ended get an email.
//
// Body: { place_id: uuid, manager_id: uuid }
// Response: { ok: true, already }   already: this transfer was done before
//   400 a bad place_id or manager_id · 403 owner_only, or staff_only for an
//   owner: they offer the place to another person, who accepts
//   (business-organization-place-move, MESITA-7469) · 404 not_found (no access
//   to the place) · 409 not_an_editor (not a live member of this place's team)
//   | in_flight (a payment is on its way there) · 500 with a request_id: the
//   transfer may have been written, so reload before trying again

import "jsr:@supabase/functions-js/edge-runtime.d.ts";
import { json, readJson, serveJson } from "../_shared/core/http.ts";
import { requireBusinessRequest } from "../_shared/core/request.ts";
import { isUuid } from "../_shared/places/place-id.ts";
import { canManage, ownerOnly, requirePlaceAccess } from "../_shared/business/place-access.ts";
import { transferPlace } from "../_shared/business/place-transfer.ts";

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
    return json({ ok: false, code: "staff_only", error: "Use Move on your Organization page, on the Mesita Business website" }, 403);
  }

  return await transferPlace({ admin, user }, { placeId, managerId });
});
