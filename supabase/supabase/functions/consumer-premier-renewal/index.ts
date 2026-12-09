// Supabase Edge Function — consumer-premier-renewal
//
// MESITA-6468 (pricing plan step 5): a Premier subscription's renewal, from
// the guest app. The payer turns renewal on or off while nobody owns the
// place; once a verified owner claims it, only the owner does (an owner
// signed in on the phone uses this door too), and the owner may take
// billing over from the period end (_shared/premier/renewal-control.ts).
// Behind the `premier_subscriptions` flag.
//
// Body: { place_id: uuid, action: "renewal_on" | "renewal_off" | "take_over",
//         tier?: 1 | 2, return_url?: string }   (tier and return_url: take_over)
// Response: renewal  { ok: true, renews, status, current_period_end }
//           take_over { ok: true, url, mode: "subscription", flow_id, expires_at, starts_at, resumed? }
//         | { ok: false, code: "not_found" | "archived" | "unlisted", error }   (HTTP 200)
//         | 400 { ok: false, code: "place_invalid" | "action_invalid" | "tier_invalid" | "return_url_invalid", error }
//         | 403 { ok: false, code: "place_managed_by_owner" | "payer_only" | "claim_required" | "owner_only", error }
//         | 404 { ok: false, code: "not_available" | "no_subscription", error }
//         | 409 { ok: false, code: "take_over_scheduled" | "take_over_too_late" | "take_over_not_needed" | "in_progress", error }
//         | 502 { ok: false, code: "checkout_create_failed", error, retryable, flow_id? }
//         | 503 { ok: false, code: "not_configured" | "stripe_unavailable" | "prices_unavailable", error }

import "jsr:@supabase/functions-js/edge-runtime.d.ts";
import { readJson, serveJson } from "../_shared/core/http.ts";
import { requireConsumerRequest } from "../_shared/core/request.ts";
import { handleRenewal, renewalDeps } from "../_shared/premier/renewal-control.ts";

serveJson("consumer-premier-renewal", async (req) => {
  const ctx = await requireConsumerRequest(req);
  if (ctx instanceof Response) return ctx;
  const bodyRes = await readJson<Record<string, unknown>>(req);
  if (!bodyRes.ok) return bodyRes.response;
  return await handleRenewal(renewalDeps(ctx.admin), ctx.user, bodyRes.body, "consumer-premier-renewal");
});
