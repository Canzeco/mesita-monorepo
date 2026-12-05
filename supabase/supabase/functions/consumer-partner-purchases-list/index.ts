// Supabase Edge Function — consumer-partner-purchases-list
//
// MESITA-5743 (Genesis I4). The partner console's purchases: every purchase
// that used the signed-in partner's codes, newest first, with what was
// bought, the place's public name, what was paid and the commission, each
// in integer minor units with its currency. Only the caller's own rows. The
// rules are _shared/partners/reads.ts. Behind genesis_partners: off, 404
// not_available.
//
// Body: {}
// Response: 200 { ok: true, test_mode, purchases: [...] }
//         | 403 not_partner | 404 not_available | 500 | 401 signed out

import "jsr:@supabase/functions-js/edge-runtime.d.ts";
import { serveJson } from "../_shared/core/http.ts";
import { requireConsumerRequest } from "../_shared/core/request.ts";
import { paymentsLivemode } from "../_shared/integrations/stripe/stripe.ts";
import { listPartnerPurchases } from "../_shared/partners/reads.ts";

serveJson("consumer-partner-purchases-list", async (req) => {
  const ctx = await requireConsumerRequest(req);
  if (ctx instanceof Response) return ctx;

  return await listPartnerPurchases({ admin: ctx.admin, stripe: null, livemode: paymentsLivemode() }, ctx.user);
});
