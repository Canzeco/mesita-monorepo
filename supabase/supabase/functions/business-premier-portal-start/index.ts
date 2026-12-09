// Supabase Edge Function — business-premier-portal-start
//
// MESITA-6473 (pricing plan step 11): "Manage card and invoices" on
// Business › Premier opens Stripe's Customer Portal for the caller's OWN
// Stripe customer (consumer_stripe_customers, by the caller's id; the body
// never names a customer). The Portal's configuration has cancellation and
// plan changes off (a Stripe dashboard setting), so renewal stays on
// Mesita's toggle. Behind premier_subscriptions: off, 404 not_available.
//
// Body: { return_url: string }  (a Mesita address)
// Response: { ok: true, url }
//         | 400 return_url_invalid · 404 not_available · no_customer
//         | 502 stripe_unavailable · 503 not_configured

import "jsr:@supabase/functions-js/edge-runtime.d.ts";
import { readJson, serveJson } from "../_shared/core/http.ts";
import { requireBusinessRequest } from "../_shared/core/request.ts";
import { portalDeps, startPortal } from "../_shared/premier/subscription-manage.ts";

serveJson("business-premier-portal-start", async (req) => {
  const ctx = await requireBusinessRequest(req);
  if (ctx instanceof Response) return ctx;
  const bodyRes = await readJson<Record<string, unknown>>(req);
  if (!bodyRes.ok) return bodyRes.response;
  return await startPortal(portalDeps(ctx.admin), ctx.user.id, bodyRes.body);
});
