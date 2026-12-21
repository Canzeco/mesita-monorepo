// Supabase Edge Function — admin-bid-interest-notify
//
// MESITA-7598 (B5): bids are open, so tell the guests who pressed "Tell me
// when it's ready" (bid_interest). Each guest not yet told gets one
// Me › Notifications row (kind bids_open) and one push saying Bid Credits are
// here, once: a told guest is stamped (bid_interest.told_at) and never told
// again, so a second run sends nothing. The work is
// _shared/wallet/bid-interest.ts tellBidInterest.
//
// Built, not run: no app calls it. An admin runs it once, after the `bids`
// flag is on (B9, docs/bids/launching-bids.md); while the flag is off it
// refuses and writes nothing.
//
// Body: {} (the body is not read).
// Response: { ok: true, told, offered, more } — told: guests told this run;
//   offered: pushes handed to the sender; more: a full batch of 500 went out,
//   so run it again.
// Refusals: 401 sign_in · 403 forbidden (admins only) · 409 bids_off ·
//   500 on a database failure.

import "jsr:@supabase/functions-js/edge-runtime.d.ts";
import { json, serveJson } from "../_shared/core/http.ts";
import { requireAdminRequest } from "../_shared/core/request.ts";
import { tellBidInterest } from "../_shared/wallet/bid-interest.ts";

serveJson("admin-bid-interest-notify", async (req) => {
  const ctx = await requireAdminRequest(req);
  if (ctx instanceof Response) return ctx;

  const report = await tellBidInterest(ctx.admin);
  if (!report.ok) return json(report, report.code === "bids_off" ? 409 : 500);
  return json(report);
});
