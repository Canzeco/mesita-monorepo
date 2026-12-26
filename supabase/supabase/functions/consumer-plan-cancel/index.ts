// Supabase Edge Function — consumer-plan-cancel
//
// MESITA-3870. Me › Plan's Cancel: Pro stops renewing. The month already paid
// runs out (plan_paid_until), then the guest is on Free; nothing is refunded.
// Upgrade (consumer-plan-start) turns the renewal back on until then.
//
// Body: {}
// Response: { ok: true, paid_until: string | null }
//         | { ok: false, code: "not_subscribed" | "stripe_unavailable", error }

import "jsr:@supabase/functions-js/edge-runtime.d.ts";
import { serveJson } from "../_shared/core/http.ts";
import { requireConsumerRequest } from "../_shared/core/request.ts";
import { cancelPlan } from "../_shared/consumers/plan-checkout.ts";

serveJson("consumer-plan-cancel", async (req) => {
  const ctx = await requireConsumerRequest(req);
  if (ctx instanceof Response) return ctx;
  return await cancelPlan(ctx);
});
