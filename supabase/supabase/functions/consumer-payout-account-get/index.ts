// Supabase Edge Function — consumer-payout-account-get
//
// MESITA-7129. Whether Mesita can pay the signed-in guest in their bank: only
// the caller's own row, and never a bank detail. The rules are
// _shared/payouts/payee.ts. Behind global_payouts: off, 404 not_available and
// no Stripe call.
//
// Body: { returned?: true }   when the guest has just come back from the form
// Response: 200 { ok: true, state: "needs_bank" | "ready", bank_added: boolean, bank_changed_at: string | null }
//         | 404 not_available | 500 failed | 401 signed out

import "jsr:@supabase/functions-js/edge-runtime.d.ts";
import { readJsonOr, serveJson } from "../_shared/core/http.ts";
import { requireConsumerRequest } from "../_shared/core/request.ts";
import { answerPayoutAccountGet, payoutDeps } from "../_shared/payouts/payee.ts";

serveJson("consumer-payout-account-get", async (req) => {
  const ctx = await requireConsumerRequest(req);
  if (ctx instanceof Response) return ctx;

  const body = await readJsonOr<Record<string, unknown>>(req, {});
  return await answerPayoutAccountGet(payoutDeps(ctx.admin), ctx.user, body);
});
