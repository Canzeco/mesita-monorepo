// Supabase Edge Function — consumer-bids-list
//
// MESITA-6542 (Bids 1): the signed-in guest's bids, newest first (at most
// 50), each with its catalog status (Live · Paid, bonus pending · Completed ·
// Expired · Cancelled · Failed), the falling bonus now while it is live, and
// the numbers the send screen shows (`rules`). Behind the `bids` flag: off,
// a guest with bids reads them with no place to send one to, and a guest with
// none gets 404 not_available (MESITA-8235). Read by the phone's Pay › Bid Credits and Tickets › Bids
// (MESITA-6543).
//
// MESITA-6543 (Bids 2): it also lists the places that take a bid now (Pick
// places: active, in pesos or dollars (MESITA-6773), Payments › Bids on, Stripe charging), nearest
// first when the phone sends its rounded point, each with its pin and a
// `saved` heart, and the names of the places on the guest's bids. The point
// is used for distance and dropped: never stored, never logged.
//
// Body: { lat?: number, lng?: number }
// Response: { ok: true, rules: { amounts_cents (pesos), currency (mxn),
//   amounts_by_currency: { mxn: [...], usd: [...] } (MESITA-6773), start_bps,
//   floor_bps, decay_bps_per_min, hold_min, min_places, max_places,
//   bonus_after_sec,
//   bonus_wait_line }, places: [{ place_id, name, photo, address, lat, lng,
//   distance_m, saved, currency }], place_names: { [place_id]: { name, photo } },
//   bids: [{ id, status, amount_cents, currency,
//   bonus_bps, bonus_cents, credit_cents, expires_at, seconds_left,
//   accepted_at, bonus_available_at, place_ids, accepted_place_id,
//   show_profile, card_pm_id, … }] }
// Refusals: 401 sign_in · 400 bad_location (+field) · 404 not_available

import "jsr:@supabase/functions-js/edge-runtime.d.ts";
import { json, readJsonOr, serveJson } from "../_shared/core/http.ts";
import { requireConsumerRequest } from "../_shared/core/request.ts";
import { readLocation } from "../_shared/bills/pay-places.ts";
import { listGuestBids } from "../_shared/wallet/bid-guest.ts";

serveJson("consumer-bids-list", async (req) => {
  const ctx = await requireConsumerRequest(req);
  if (ctx instanceof Response) return ctx;

  const body = await readJsonOr<Record<string, unknown>>(req, {});
  const loc = readLocation(body);
  if (!loc.ok) return json({ ok: false, code: "bad_location", field: loc.field, error: `${loc.field} is not a coordinate` }, 400);

  return await listGuestBids(ctx.admin, ctx.user.id, Date.now(), loc.coords);
});
