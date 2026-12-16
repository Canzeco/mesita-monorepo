// Supabase Edge Function — business-commerce-terminate
//
// MESITA-7124: the place's owner ends its Commerce account for good. Dark
// behind the `commerce_terminate` flag. `preview` says what the place would
// owe; `terminate` ends it: guests' credit locks, gift links go back to their
// sender, bids close, and the place owes every guest's credit at face value.
// It cannot be undone, and a second call answers the first.
//
// Body:     { place_id, action: "preview" }
//           { place_id, action: "terminate", commerce_account_id, expected_cents }
//           (expected_cents: the owed_cents the owner read and confirmed)
// Response: preview   { ok: true, account: CommerceView }
//           terminate { ok: true, already, account: CommerceView }
// Errors:   not_available 404 (the flag) · bad_request 400 · not_found 404 ·
//           owner_only 403 · no_account 409 · not_signed 409 ·
//           purchase_in_flight, bill_in_flight, bid_in_flight 409 ·
//           other_currency 409 · amount_changed 409 { owed_cents, currency }
// Auth:     the caller's live owner seat at this place. An editor is refused,
//           and so are Mesita staff without the seat: theirs is
//           admin-commerce-terminate.

import "jsr:@supabase/functions-js/edge-runtime.d.ts";
import { failWithRequestId, json, readJson, serveJson } from "../_shared/core/http.ts";
import { requireBusinessRequest } from "../_shared/core/request.ts";
import { ownsPlace, requirePlaceAccess } from "../_shared/business/place-access.ts";
import { isUuid } from "../_shared/places/place-id.ts";
import { handleCommerceTerminate, TERMINATE_OFF, terminateOn, terminateRefusal } from "../_shared/business/commerce-terminate.ts";

serveJson("business-commerce-terminate", async (req) => {
  const ctx = await requireBusinessRequest(req);
  if (ctx instanceof Response) return ctx;
  const { admin, user } = ctx;
  if (!(await terminateOn(admin))) return json(TERMINATE_OFF, 404);

  const bodyRes = await readJson<Record<string, unknown>>(req);
  if (!bodyRes.ok) return bodyRes.response;
  const placeId = bodyRes.body.place_id;
  if (!isUuid(placeId)) return terminateRefusal("bad_request");
  const access = await requirePlaceAccess(admin, user, placeId);
  if (access instanceof Response) return access;

  try {
    if (!(await ownsPlace(admin, user.id, placeId))) return terminateRefusal("owner_only");
    return await handleCommerceTerminate(admin, { id: user.id, role: "owner", note: null }, bodyRes.body, "business-commerce-terminate");
  } catch (err) {
    return failWithRequestId("business-commerce-terminate", "Couldn't end the account. Try again.", err);
  }
});
