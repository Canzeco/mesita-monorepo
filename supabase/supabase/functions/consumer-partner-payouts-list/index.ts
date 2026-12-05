// Supabase Edge Function — consumer-partner-payouts-list
//
// MESITA-5743 (Genesis I4). The partner console's payouts: the transfers
// Mesita made to the signed-in partner's Stripe account, newest first, and
// whether Stripe's Express dashboard (where the bank payouts live) can be
// opened. The one-time login link is made only when the button asks for it
// (MESITA-5894): a plain read makes no Stripe call. It lists what Mesita
// knows; it does not copy Stripe's payout schedule. The rules are _shared/partners/reads.ts. Behind
// genesis_partners: off, 404 not_available and no Stripe call.
//
// Body: {} (the read) | { dashboard_link: true } (the button's tap)
// Response: 200 { ok: true, test_mode, transfers: [...], dashboard: boolean, dashboard_url: string | null }
//         | 403 not_partner | 404 not_available | 500 | 401 signed out

import "jsr:@supabase/functions-js/edge-runtime.d.ts";
import { readJsonOr, serveJson } from "../_shared/core/http.ts";
import { requireConsumerRequest } from "../_shared/core/request.ts";
import { paymentsLivemode, paymentsStripeKey, stripeClient } from "../_shared/integrations/stripe/stripe.ts";
import { listPartnerPayouts } from "../_shared/partners/reads.ts";

serveJson("consumer-partner-payouts-list", async (req) => {
  const ctx = await requireConsumerRequest(req);
  if (ctx instanceof Response) return ctx;

  const body = await readJsonOr<Record<string, unknown>>(req, {});
  const key = paymentsStripeKey();
  return await listPartnerPayouts({ admin: ctx.admin, stripe: key ? stripeClient(key) : null, livemode: paymentsLivemode() }, ctx.user, body);
});
