// Supabase Edge Function — business-credit-line-seen
//
// MESITA-5737 (Genesis A1, point 33): the owner has read Mesita's decision on
// a credit line request. Called once by the Credit or Onboard page that drew
// the notice (business-place-get's `credit_decision`); stamps that line, and
// any decision of the place made before it, as read, so the side menu's dot
// and the notice are gone on every device from the next load.
//
// Whoever runs the place (owner or editor, Mesita staff included when they
// hold a live membership) stamps it. Mesita staff opening a place they do not
// run read the notice without stamping it: the owner has not seen it yet. Idempotent: a stamped line is not stamped again.
//
// MESITA-7712: `kind` names the capacity whose decision was read: "standard"
// (also what a body with no kind means) or "special". Only decisions of that
// kind are stamped, so reading the balance limit's decision leaves a Special
// capacity one unread. A line of the other kind is kind_mismatch.
//
// Body: { place_id, line_id, kind?: "standard" | "special" }
// Response: { ok: true, marked: number }   (0 for staff, or when already read)
// Errors: bad_request 400 · not_found 404 (no such place for you, or the line
//         is not this place's) · not_pending 409 { status: "not_decided" }
//         when the line is pending or withdrawn · kind_mismatch 409 (kind)
//
// Example request:
//   { "place_id": "5d1c1f0e-8a4b-4a0e-9d55-2f6f3b1a7c90", "line_id": "7a2e9d3c-1b4f-4e6a-8c0d-9f5b2a1e3d47", "kind": "special" }
// Example response:
//   { "ok": true, "marked": 1 }

import "jsr:@supabase/functions-js/edge-runtime.d.ts";
import { json, readJson, serveJson } from "../_shared/core/http.ts";
import { requireBusinessRequest } from "../_shared/core/request.ts";
import { isLiveManager, managerRow, requirePlaceAccess } from "../_shared/business/place-access.ts";
import { isUuid } from "../_shared/places/place-id.ts";
import { BAD_KIND_SENTENCE, creditLineError, KIND_MISMATCH, markDecisionsSeen, parseCapacityKind } from "../_shared/business/credit-lines.ts";
import { paymentsLivemode } from "../_shared/integrations/stripe/stripe.ts";

serveJson("business-credit-line-seen", async (req) => {
  const ctx = await requireBusinessRequest(req);
  if (ctx instanceof Response) return ctx;
  const { admin, user } = ctx;

  const bodyRes = await readJson<Record<string, unknown>>(req);
  if (!bodyRes.ok) return bodyRes.response;
  const { place_id: placeId, line_id: lineId } = bodyRes.body;
  if (!isUuid(placeId) || !isUuid(lineId)) return creditLineError("bad_request", "place_id and line_id must be ids");
  const kind = parseCapacityKind(bodyRes.body.kind);
  if (kind === null) return creditLineError("bad_request", BAD_KIND_SENTENCE);

  const access = await requirePlaceAccess(admin, user, placeId);
  if (access instanceof Response) return access;
  // Staff win in placeAccess, so a staff member who also runs this place is
  // checked for their own live membership row: then they stamp like an owner.
  if (access.role === "superadmin" && !isLiveManager(await managerRow(admin, placeId, user.id))) {
    return json({ ok: true, marked: 0 });
  }

  const r = await markDecisionsSeen(admin, placeId, paymentsLivemode(), lineId, kind);
  if (!r.ok) {
    if (r.code === "kind_mismatch") return creditLineError("kind_mismatch", KIND_MISMATCH, { kind: r.kind });
    return r.code === "not_found"
      ? creditLineError("not_found", "No such capacity request")
      : creditLineError("not_pending", "That request has no decision yet", { status: "not_decided" });
  }
  console.log("[business-credit-line-seen]", JSON.stringify({ place_id: placeId, line_id: lineId, by: user.id, marked: r.marked }));
  return json({ ok: true, marked: r.marked });
});
