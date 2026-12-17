// Supabase Edge Function — consumer-bid-interest-get
//
// Whether the signed-in guest already asked to be told when bids open
// (MESITA-7224), for the phone's Bid Credits · Coming soon page. Never behind
// the `bids` flag: it exists for the time bids are off.
//
// Body: {} (ignored). Response: { ok: true, saved: boolean }
// Touches only the caller's own row: the consumer id is the JWT's user id.

import "jsr:@supabase/functions-js/edge-runtime.d.ts";
import { serveJson } from "../_shared/core/http.ts";
import { requireConsumerRequest } from "../_shared/core/request.ts";
import { readBidInterest } from "../_shared/wallet/bid-interest.ts";

serveJson("consumer-bid-interest-get", async (req) => {
  const ctx = await requireConsumerRequest(req);
  if (ctx instanceof Response) return ctx;
  return await readBidInterest(ctx.admin, ctx.user.id);
});
