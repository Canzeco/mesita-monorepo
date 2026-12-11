// Supabase Edge Function — business-bid-list
//
// MESITA-6542 (Bids 1), MESITA-6544 (Monitor › Bids): the bids guests sent to
// one place. Any member of the place reads it. Behind the `bids` flag: off,
// 404 not_available. Each bid carries its status as this place reads it
// (Live · Paid, bonus pending · Completed · Expired · Cancelled · Failed ·
// Taken by another place), the falling bonus now, what the place gets (90% of
// the price, MESITA-6459, before Stripe's fee), whether its full credit fits the place's room now, how many
// places it was sent to, its timeline (sent · accepted · bonus · ended) and
// the guest: first name, last initial and photo when they chose to show
// their profile, else "Private guest".
//
// Body: { place_id: uuid, scope?: "live" | "full" (default),
//   before?: { created_at, id } (the `next` of the page before) }
// Response, scope "live" (the menu badge and the 5 s poll):
//   { ok: true, scope: "live", place_credit: { available_cents, limit_cents } | null, live: [bid] }
// Response, scope "full" (the page): the same plus
//   history: [bid] (ended bids, newest first, 50 a page), next: cursor | null,
//   stats: { live, sent, ended, accepted, received_cents, credit_cents, bonus_cents }
// bid: { id, status, status_label, amount_cents, currency, bonus_bps,
//   bonus_cents, credit_cents, place_cents, give_cents, created_at, expires_at,
//   seconds_left, accepted_at, bonus_available_at, fits, places_count,
//   timeline: [{ key: sent | accepted | bonus | ended, at }],
//   guest: { private: true, label } | { private: false, name, avatar_url } }
// Refusals: 400 invalid · 401 · 403 google_only · 404 not_found | not_available

import "jsr:@supabase/functions-js/edge-runtime.d.ts";
import { json, readJson, serveJson } from "../_shared/core/http.ts";
import { requireBusinessRequest } from "../_shared/core/request.ts";
import { requirePlaceAccess } from "../_shared/business/place-access.ts";
import { isUuid } from "../_shared/places/place-id.ts";
import { listPlaceBids, parseBidListBody } from "../_shared/wallet/bids.ts";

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

  const opts = parseBidListBody(bodyRes.body);
  if (!opts.ok) return json({ ok: false, code: "invalid", field: opts.field, error: opts.error }, 400);

  return await listPlaceBids(admin, placeId, { scope: opts.scope, before: opts.before });
});
