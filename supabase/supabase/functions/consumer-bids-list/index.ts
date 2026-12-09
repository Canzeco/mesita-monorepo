// Supabase Edge Function — consumer-bids-list
//
// MESITA-6542 (Bids 1): the signed-in guest's bids, newest first (at most
// 50), each with its catalog status (Live · Paid, bonus pending · Completed ·
// Expired · Cancelled · Failed), the falling bonus now while it is live, and
// the numbers the send screen shows (`rules`). Behind the `bids` flag: off,
// 404 not_available. Read by the phone's Pay › Bid Credits and Tickets › Bids
// (MESITA-6543).
//
// Body: {}
// Response: { ok: true, rules: { amounts_cents, currency, start_bps,
//   floor_bps, decay_bps_per_min, max_places, bonus_after_sec,
//   bonus_wait_line }, bids: [{ id, status, amount_cents, currency,
//   bonus_bps, bonus_cents, credit_cents, expires_at, seconds_left,
//   accepted_at, bonus_available_at, place_ids, accepted_place_id,
//   show_profile, … }] }
// Refusals: 401 sign_in · 404 not_available

import "jsr:@supabase/functions-js/edge-runtime.d.ts";
import { serveJson } from "../_shared/core/http.ts";
import { requireConsumerRequest } from "../_shared/core/request.ts";
import { listGuestBids } from "../_shared/wallet/bids.ts";

serveJson("consumer-bids-list", async (req) => {
  const ctx = await requireConsumerRequest(req);
  if (ctx instanceof Response) return ctx;

  return await listGuestBids(ctx.admin, ctx.user.id);
});
