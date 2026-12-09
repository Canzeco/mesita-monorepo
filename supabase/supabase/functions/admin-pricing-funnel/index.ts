// Supabase Edge Function — admin-pricing-funnel
//
// MESITA-6474 (pricing plan step 12, accepted X4): Admin › Pricing's
// **Add and upgrade funnels** card. Read-only, counted on every load from the
// raw rows (Rules §2):
//   - funnel_events, both funnels (add, upgrade), by flow: of the flows
//     started in the last 30 days, how many reached each step;
//   - the upgrade flows stuck at the claim (claim_started, no
//     claim_verified), longest waiting first;
//   - stripe_platform_events rows with an error_code in the same 30 days,
//     each with the premier_subscriptions row its fix line resyncs
//     (admin-premier-ops `resync`).
//
// Body: {} (ignored)
// Response: { ok: true, window_days: 30, since,
//   funnels: { add: { flows, steps: { add_started, tier_shown,
//       checkout_started, add_paid, place_added, add_abandoned } },
//     upgrade: { flows, steps: { upgrade_started, claim_started,
//       claim_verified, checkout_started, upgrade_paid } },
//     stuck: [{ flow_id, place_id, place_name, user_id,
//       upgrade_started_at, claim_started_at }] (at most 100),
//     stuck_total, capped } | null,
//   failed_events: { events: [{ id, type, received_at, error_code, detail,
//       row_id }] (at most 100, newest first), total } | null }
//   A half that failed to read answers null; the other still loads.
// Errors: 401 signed out · 403 not a super-admin (nothing is read).
// The work is ./funnel.ts.

import "jsr:@supabase/functions-js/edge-runtime.d.ts";
import { jsonOk, serveJson } from "../_shared/core/http.ts";
import { requireAdminRequest } from "../_shared/core/request.ts";
import { pricingFunnel } from "./funnel.ts";

serveJson("admin-pricing-funnel", async (req) => {
  const ctx = await requireAdminRequest(req);
  if (ctx instanceof Response) return ctx;
  return jsonOk(await pricingFunnel(ctx.admin));
});
