// Supabase Edge Function — consumer-partner-payouts-list
//
// MESITA-5743, MESITA-7132: what Mesita sent the signed-in referrer's bank
// account for their commissions, newest first. A canceled payout sent nothing
// and is left out. The rules are _shared/partners/reads.ts. Behind
// genesis_partners: off, 404 not_available. Nothing calls Stripe.
//
// Body: {}
// Response: 200 { ok: true, test_mode, payouts: [{ id, created_at, amount_cents, currency,
//                 state: "on_its_way" | "paid" | "needs_bank" | "problem", paid_at }] }
//         | 403 not_partner | 404 not_available | 500 | 401 signed out

import "jsr:@supabase/functions-js/edge-runtime.d.ts";
import { serveJson } from "../_shared/core/http.ts";
import { requireConsumerRequest } from "../_shared/core/request.ts";
import { listPartnerPayouts, partnerReadDeps } from "../_shared/partners/reads.ts";

serveJson("consumer-partner-payouts-list", async (req) => {
  const ctx = await requireConsumerRequest(req);
  if (ctx instanceof Response) return ctx;

  return await listPartnerPayouts(partnerReadDeps(ctx.admin), ctx.user);
});
