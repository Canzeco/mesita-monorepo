// Supabase Edge Function — consumer-web-start-plan
//
// MESITA-3870. Me › Plan's Upgrade: a Stripe Checkout for Pro, $2 a month
// (_shared/consumers/guest-plan.ts), billed on the guest's own Premier customer in
// Premier's Stripe universe (test until Pato flips STRIPE_MODE). Nothing is
// granted here; consumer-web-get-plan grants Pro when Checkout returns paid.
//
// NEVER SOLD TWICE (MESITA-4915): the row can miss a paid subscription (only
// the session id ties it to the guest), so Stripe is asked by customer first.
// A paying one is written to the row and answers as below; an unpaid one
// sends the guest to its own invoice, or is refused (`payment_pending`).
//
// A guest already on Pro who cancelled gets the renewal back instead
// (`resumed: true`, no Checkout). A guest on Pro is refused (`already_pro`).
//
// Body: { return_url: string }
// Response: { ok: true, url: string } | { ok: true, resumed: true }
//         | { ok: false, code: "already_pro" | "payment_pending" | "stripe_unavailable", error }

import "jsr:@supabase/functions-js/edge-runtime.d.ts";
import { json, readJson, serveJson } from "../_shared/core/http.ts";
import { requireConsumerRequest } from "../_shared/core/request.ts";
import { isAllowedReturnUrl } from "../_shared/integrations/stripe/stripe.ts";
import { startPlan } from "../_shared/consumers/plan-checkout.ts";

serveJson("consumer-web-start-plan", async (req) => {
  const ctx = await requireConsumerRequest(req);
  if (ctx instanceof Response) return ctx;

  const bodyRes = await readJson<Record<string, unknown>>(req);
  if (!bodyRes.ok) return bodyRes.response;
  const returnUrl = bodyRes.body.return_url;
  if (typeof returnUrl !== "string" || !isAllowedReturnUrl(returnUrl)) {
    return json({ ok: false, error: "return_url is not a Mesita address" }, 400);
  }
  return await startPlan(ctx, { returnUrl });
});
