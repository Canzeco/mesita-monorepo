// Supabase Edge Function — business-premier-renewal
//
// MESITA-6468 (pricing plan step 5): the owner's hand on a Premier
// subscription from the Business Console (Google sign-in). Once a place is
// claimed, its verified owner decides renewal, whoever pays: turn the
// payer's renewal on or off, or take billing over from the payer's period
// end (_shared/premier/renewal-control.ts, the same work as
// consumer-premier-renewal). Behind the `premier_subscriptions` flag.
//
// Body: { place_id: uuid, action: "renewal_on" | "renewal_off" | "take_over",
//         tier?: 1 | 2, return_url?: string }   (tier and return_url: take_over)
// Response: renewal  { ok: true, renews, status, current_period_end }
//           take_over { ok: true, url, mode: "subscription", flow_id, expires_at, starts_at, resumed? }
//         | { ok: false, code: "not_found" | "archived" | "unlisted", error }   (HTTP 200)
//         | 400 { ok: false, code: "place_invalid" | "action_invalid" | "tier_invalid" | "return_url_invalid", error }
//         | 403 { ok: false, code: "place_managed_by_owner" | "payer_only" | "claim_required" | "owner_only" | "google_only", error }
//         | 404 { ok: false, code: "not_available" | "no_subscription", error }
//         | 409 { ok: false, code: "take_over_scheduled" | "take_over_too_late" | "take_over_not_needed" | "in_progress", error }
//         | 502 { ok: false, code: "checkout_create_failed", error, retryable, flow_id? }
//         | 503 { ok: false, code: "not_configured" | "stripe_unavailable" | "prices_unavailable", error }

import "jsr:@supabase/functions-js/edge-runtime.d.ts";
import { readJson, serveJson } from "../_shared/core/http.ts";
import { requireBusinessRequest } from "../_shared/core/request.ts";
import { handleRenewal, renewalDeps } from "../_shared/premier/renewal-control.ts";

serveJson("business-premier-renewal", async (req) => {
  const ctx = await requireBusinessRequest(req);
  if (ctx instanceof Response) return ctx;
  const bodyRes = await readJson<Record<string, unknown>>(req);
  if (!bodyRes.ok) return bodyRes.response;
  return await handleRenewal(renewalDeps(ctx.admin), ctx.user, bodyRes.body, "business-premier-renewal");
});
