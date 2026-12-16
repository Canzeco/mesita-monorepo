// Supabase Edge Function — consumer-payout-account-start
//
// MESITA-7129. A guest adds the bank account Mesita pays them in, or changes
// it: every call answers a fresh link to Stripe's own form, which opens once
// and dies in about five minutes. The guest types their bank account there;
// Mesita never sees it. The rules are _shared/payouts/payee.ts. Behind
// global_payouts: off, 404 not_available and no Stripe call. The test guest is
// refused at the door.
//
// Body: { return_url: string, email?: string }
//   return_url  https on mesita.ai or a subdomain; comes back with
//               ?stripe=return, or ?stripe=refresh when the link was dead
//   email       only for a guest whose account has none (code email_needed)
// Response: 200 { ok: true, url, expires_at }
//         | 400 invalid | 404 not_available | 409 no_profile | email_needed
//         | 500 failed | 502 stripe | 503 stripe_off | 401 signed out

import "jsr:@supabase/functions-js/edge-runtime.d.ts";
import { readJson, serveJson } from "../_shared/core/http.ts";
import { requireConsumerRequest } from "../_shared/core/request.ts";
import { payoutDeps, startPayoutAccount } from "../_shared/payouts/payee.ts";

serveJson("consumer-payout-account-start", async (req) => {
  const ctx = await requireConsumerRequest(req);
  if (ctx instanceof Response) return ctx;

  const body = await readJson<Record<string, unknown>>(req);
  if (!body.ok) return body.response;
  return await startPayoutAccount(payoutDeps(ctx.admin), ctx.user, body.body);
});
