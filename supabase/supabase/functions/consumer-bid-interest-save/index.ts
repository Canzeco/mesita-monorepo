// Supabase Edge Function — consumer-bid-interest-save
//
// The signed-in guest asks to be told when bids open; saved once
// (MESITA-7224), for the phone's Bid Credits · Coming soon page. Never behind
// the `bids` flag: it exists for the time bids are off.
//
// Body: {} (ignored). Response: { ok: true, saved: true }
// Touches only the caller's own row: the consumer id is the JWT's user id.

import "jsr:@supabase/functions-js/edge-runtime.d.ts";
import { serveJson } from "../_shared/core/http.ts";
import { requireConsumerRequest } from "../_shared/core/request.ts";
import { saveBidInterest } from "../_shared/wallet/bid-interest.ts";

serveJson("consumer-bid-interest-save", async (req) => {
  const ctx = await requireConsumerRequest(req);
  if (ctx instanceof Response) return ctx;
  return await saveBidInterest(ctx.admin, ctx.user.id);
});
