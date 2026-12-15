// Supabase Edge Function — consumer-bid-cancel
//
// MESITA-6542 (Bids 1): the guest takes back their own live bid (SQL
// wallet_bid_cancel, under the bid's row lock). A bid a place is already
// charging, or that ended, cannot be. Never behind the `bids` flag: a guest
// can always cancel a live bid.
//
// Body: { bid_id: uuid }
// Response: { ok: true, status: "cancelled" } (also when it already was)
// Refusals: 400 bad_body · 401 sign_in · 404 not_found ·
//   409 not_live (+status: accepting | accepted | expired | failed)

import "jsr:@supabase/functions-js/edge-runtime.d.ts";
import { json, readJson, serveJson } from "../_shared/core/http.ts";
import { requireConsumerRequest } from "../_shared/core/request.ts";
import { isUuid } from "../_shared/places/place-id.ts";
import { cancelBid } from "../_shared/wallet/bid-guest.ts";

serveJson("consumer-bid-cancel", async (req) => {
  const ctx = await requireConsumerRequest(req);
  if (ctx instanceof Response) return ctx;

  const bodyRes = await readJson<Record<string, unknown>>(req);
  if (!bodyRes.ok) return bodyRes.response;
  const { bid_id: bidId } = bodyRes.body;
  if (!isUuid(bidId)) return json({ ok: false, code: "bad_body", field: "bid_id", error: "bid_id must be a uuid" }, 400);

  return await cancelBid(ctx.admin, ctx.user.id, bidId);
});
