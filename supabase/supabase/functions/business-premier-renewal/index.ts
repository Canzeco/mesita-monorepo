// Supabase Edge Function — business-premier-renewal
//
// MESITA-7478: the owner turns the place's Premier subscription's renewal off
// or back on, from the Premier page of Mesita Business. Google sign-in only.
//
// Off: nothing is refunded and nothing is charged again; Premier stays until
// the paid days end. On: only while Stripe is still collecting it. Only the
// owner whose card pays may change it
// (_shared/premier/premier-subscription.ts, setOwnerRenewal).
//
// Body: { place_id: uuid, renew: boolean }
// Response: { ok: true, subscription: { status, renews, period_end, amount_cents, currency, mine, stop_reason } | null }
//         | 400 { ok: false, code: "place_invalid" | "renew_invalid", error }
//         | 403 { ok: false, code: "owner_only", error }
//         | 404 { ok: false, code: "no_subscription", error }
//         | 409 { ok: false, code: "past_due", error }     (renew: true while a renewal is unpaid)
//         | 503 { ok: false, code: "stripe_unavailable", error }

import "jsr:@supabase/functions-js/edge-runtime.d.ts";
import { readJson, serveJson } from "../_shared/core/http.ts";
import { requireBusinessRequest } from "../_shared/core/request.ts";
import { setOwnerRenewal } from "../_shared/premier/premier-subscription.ts";

serveJson("business-premier-renewal", async (req) => {
  const ctx = await requireBusinessRequest(req);
  if (ctx instanceof Response) return ctx;

  const bodyRes = await readJson<Record<string, unknown>>(req);
  if (!bodyRes.ok) return bodyRes.response;
  return await setOwnerRenewal(ctx, bodyRes.body);
});
