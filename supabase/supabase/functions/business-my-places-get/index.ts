// Supabase Edge Function — business-my-places-get
//
// MESITA-7554 (was business-organization-get). The Places page: the places the
// caller owns, what waits on each, who asks to join them and the places other
// people offered the caller. A place's team is business-team-get.
//
// Body: {}
// Response: { ok: true,
//   places: [{ place_id, name, photo, sells, closing: { since, owed_cents,
//   currency } | null, move: { email, offered_at, opens_at, ends_at } | null,
//   credit: { owed_cents, currency, blocked } | null }],
//   requests: [{ id, email, method, place_id, place, created_at }],
//   offers: [{ place_id, name, photo, from, offered_at, opens_at, ends_at,
//   owed_cents, currency }] }
//   (`credit` and an offer's `owed_cents` are what guests hold at the place
//   now (MESITA-7477), null when not known; `blocked` says the place cannot be
//   offered; `opens_at` is when an offer can be accepted, `ends_at` when it ends)
//   500 with a request_id

import "jsr:@supabase/functions-js/edge-runtime.d.ts";
import { failWithRequestId, json, serveJson } from "../_shared/core/http.ts";
import { requireBusinessRequest } from "../_shared/core/request.ts";
import { myPlacesPage } from "../_shared/business/my-places.ts";

serveJson("business-my-places-get", async (req) => {
  const ctx = await requireBusinessRequest(req);
  if (ctx instanceof Response) return ctx;
  const { admin, user } = ctx;
  try {
    return json({ ok: true, ...(await myPlacesPage(admin, user.id, user.emailLower)) });
  } catch (err) {
    return failWithRequestId("business-my-places-get", "Couldn't read your places. Try again.", err, { step: "read" });
  }
});
