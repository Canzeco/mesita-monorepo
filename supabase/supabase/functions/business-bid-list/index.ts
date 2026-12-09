// Supabase Edge Function — business-bid-list
//
// MESITA-6542 (Bids 1): the bids guests sent to one place, live or ended in
// the last 24 hours, newest first, for Monitor › Bids (MESITA-6544). Any
// member of the place reads it. Behind the `bids` flag: off, 404
// not_available. Each bid carries its status as this place reads it (Live ·
// Paid, bonus pending · Completed · Expired · Cancelled · Failed · Taken by
// another place), the falling bonus now, what the place nets (95% of the
// price), whether its full credit fits the place's room now, and the guest:
// first name, last initial and photo when they chose to show their profile,
// else "Private guest".
//
// Body: { place_id: uuid }
// Response: { ok: true, place_credit: { available_cents, limit_cents } | null,
//   bids: [{ id, status, status_label, amount_cents, currency, bonus_bps,
//   bonus_cents, credit_cents, place_cents, expires_at, seconds_left, fits,
//   guest: { private: true, label } | { private: false, name, avatar_url }, … }] }
// Refusals: 400 invalid · 401 · 403 google_only · 404 not_found | not_available

import "jsr:@supabase/functions-js/edge-runtime.d.ts";
import { json, readJson, serveJson } from "../_shared/core/http.ts";
import { requireBusinessRequest } from "../_shared/core/request.ts";
import { requirePlaceAccess } from "../_shared/business/place-access.ts";
import { isUuid } from "../_shared/places/place-id.ts";
import { listPlaceBids } from "../_shared/wallet/bids.ts";

serveJson("business-bid-list", async (req) => {
  const ctx = await requireBusinessRequest(req);
  if (ctx instanceof Response) return ctx;
  const { admin, user } = ctx;

  const bodyRes = await readJson<Record<string, unknown>>(req);
  if (!bodyRes.ok) return bodyRes.response;
  const { place_id: placeId } = bodyRes.body;
  if (!isUuid(placeId)) return json({ ok: false, code: "invalid", error: "place_id must be a Mesita place id" }, 400);

  const access = await requirePlaceAccess(admin, user, placeId);
  if (access instanceof Response) return access;

  return await listPlaceBids(admin, placeId);
});
