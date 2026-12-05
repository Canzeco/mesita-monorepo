// Supabase Edge Function — consumer-partner-get
//
// MESITA-5722 (Genesis I4). The partners site reads whether the signed-in
// guest is a partner and where their Stripe account stands: none,
// onboarding or ready. Only the caller's own row is read. The rules are
// _shared/partners/connect.ts. Behind genesis_partners: off, 404
// not_available and no Stripe call.
//
// Body: {}
// Response: 200 { ok: true, partner: boolean, deactivated: boolean, stripe_status: "none" | "onboarding" | "ready", partner_code }
//         | 404 not_available | 500 | 401 signed out

import "jsr:@supabase/functions-js/edge-runtime.d.ts";
import { serveJson } from "../_shared/core/http.ts";
import { requireConsumerRequest } from "../_shared/core/request.ts";
import { paymentsLivemode, paymentsStripeKey, stripeClient } from "../_shared/integrations/stripe/stripe.ts";
import { answerPartnerGet } from "../_shared/partners/connect.ts";

serveJson("consumer-partner-get", async (req) => {
  const ctx = await requireConsumerRequest(req);
  if (ctx instanceof Response) return ctx;

  const key = paymentsStripeKey();
  return await answerPartnerGet({ admin: ctx.admin, stripe: key ? stripeClient(key) : null, livemode: paymentsLivemode() }, ctx.user);
});
