// Supabase Edge Function — consumer-premier-renewal-set
//
// MESITA-6473 (pricing plan step 11): Me › Plan's renewal toggle for a
// Premier subscription the guest pays. Only their own row (another guest's
// reads 404 not_found); once someone else holds the place's live owner seat
// the owner decides (403 place_managed_by_owner). Stripe's
// cancel_at_period_end first, then the row from Stripe's answer through the
// one writer (_shared/premier/subscription-manage.ts setRenewal).
// Behind premier_subscriptions: off, 404 not_available.
//
// Body: { subscription_id: uuid, renew: boolean }
// Response: { ok: true, renews, period_end, changed }
//         | 400 renew_invalid · subscription_invalid
//         | 403 place_managed_by_owner
//         | 404 not_available · not_found
//         | 409 not_renewable · 502 stripe_unavailable (retryable) · 503 not_configured

import "jsr:@supabase/functions-js/edge-runtime.d.ts";
import { readJson, serveJson } from "../_shared/core/http.ts";
import { requireConsumerRequest } from "../_shared/core/request.ts";
import { manageDeps, setRenewal } from "../_shared/premier/subscription-manage.ts";

serveJson("consumer-premier-renewal-set", async (req) => {
  const ctx = await requireConsumerRequest(req);
  if (ctx instanceof Response) return ctx;
  const bodyRes = await readJson<Record<string, unknown>>(req);
  if (!bodyRes.ok) return bodyRes.response;
  return await setRenewal(manageDeps(ctx.admin), { userId: ctx.user.id, door: "consumer" }, bodyRes.body);
});
