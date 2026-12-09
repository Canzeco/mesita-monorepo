// Supabase Edge Function — business-premier-renewal-set
//
// MESITA-6473 (pricing plan step 11): Business › Premier's renewal toggle.
// Only the place's verified owner (403 owner_only). Renewal off works on any
// live subscription of the place; back on only when the owner pays it
// (403 not_payer: a guest's card is never re-armed on someone else's word).
// Stripe's cancel_at_period_end first, then the row from Stripe's answer
// through the one writer (_shared/premier/subscription-manage.ts setRenewal).
// Behind premier_subscriptions: off, 404 not_available.
//
// Body: { place_id: uuid, renew: boolean }
// Response: { ok: true, renews, period_end, changed }
//         | 400 renew_invalid · place_invalid
//         | 403 owner_only · not_payer
//         | 404 not_available · not_found (no live subscription)
//         | 409 not_renewable · 502 stripe_unavailable (retryable) · 503 not_configured

import "jsr:@supabase/functions-js/edge-runtime.d.ts";
import { readJson, serveJson } from "../_shared/core/http.ts";
import { requireBusinessRequest } from "../_shared/core/request.ts";
import { manageDeps, setRenewal } from "../_shared/premier/subscription-manage.ts";

serveJson("business-premier-renewal-set", async (req) => {
  const ctx = await requireBusinessRequest(req);
  if (ctx instanceof Response) return ctx;
  const bodyRes = await readJson<Record<string, unknown>>(req);
  if (!bodyRes.ok) return bodyRes.response;
  return await setRenewal(manageDeps(ctx.admin), { userId: ctx.user.id, door: "business" }, bodyRes.body);
});
