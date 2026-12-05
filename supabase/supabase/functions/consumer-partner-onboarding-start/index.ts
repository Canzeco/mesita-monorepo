// Supabase Edge Function — consumer-partner-onboarding-start
//
// MESITA-5722 (Genesis I3, I4). The partners site's "Connect Stripe": the
// first call makes the guest a partner (one partners row) and opens their
// Stripe connected account (transfers only); every call answers a fresh
// Stripe-hosted onboarding link for that same account. The rules are
// _shared/partners/connect.ts. Behind genesis_partners: off, 404
// not_available and no Stripe call. The test guest is refused at the door.
//
// Body: { return_url: string }   (https on mesita.ai or a subdomain)
// Response: 200 { ok: true, url, stripe_status }
//         | 400 invalid | 404 not_available | 409 partner_deactivated | no_profile
//         | 502 stripe | 503 stripe_off | 401 signed out

import "jsr:@supabase/functions-js/edge-runtime.d.ts";
import { readJson, serveJson } from "../_shared/core/http.ts";
import { requireConsumerRequest } from "../_shared/core/request.ts";
import { paymentsLivemode, paymentsStripeKey, stripeClient } from "../_shared/integrations/stripe/stripe.ts";
import { startPartnerOnboarding } from "../_shared/partners/connect.ts";

serveJson("consumer-partner-onboarding-start", async (req) => {
  const ctx = await requireConsumerRequest(req);
  if (ctx instanceof Response) return ctx;

  const bodyRes = await readJson<Record<string, unknown>>(req);
  if (!bodyRes.ok) return bodyRes.response;

  const key = paymentsStripeKey();
  return await startPartnerOnboarding(
    { admin: ctx.admin, stripe: key ? stripeClient(key) : null, livemode: paymentsLivemode() },
    ctx.user,
    bodyRes.body,
  );
});
