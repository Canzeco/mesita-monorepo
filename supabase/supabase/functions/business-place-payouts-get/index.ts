// Supabase Edge Function — business-place-payouts-get
//
// MESITA-4538: Business › Monitor › Payments, "Payouts to your bank" (Pato:
// "it must include payments and payouts to your bank"). Ten payouts read live
// from Stripe on the place's connected account. A missing account or a Stripe
// failure is an answer (state), never a 500, so the payments list still shows.
// The owner and Mesita staff only.
//
// MESITA-5368: the first page (no `before`) adds `analytics`, the balance and
// every payout summed live from Stripe; a Stripe failure leaves it out.
// MESITA-5868: each analytics amount is a list of { currency, cents }, one
// line per currency the Stripe account holds or pays out in, never the place's.
//
// Body: { place_id, before?: payout id }
// Response: { ok, state: ok|no_account|stripe_error, payouts?, next?, analytics? }

import "jsr:@supabase/functions-js/edge-runtime.d.ts";
import { json, readJson, serveJson } from "../_shared/core/http.ts";
import { requireBusinessRequest } from "../_shared/core/request.ts";
import { canManage, ownerOnly, requirePlaceAccess } from "../_shared/business/place-access.ts";
import { isUuid } from "../_shared/places/place-id.ts";
import { readAccount } from "../_shared/business/payments.ts";
import { paymentsLivemode, paymentsStripeKey, stripeClient } from "../_shared/integrations/stripe/stripe.ts";
import { readPayouts, readPayoutsAnalytics } from "../_shared/business/monitor.ts";

serveJson("business-place-payouts-get", async (req) => {
  const ctx = await requireBusinessRequest(req);
  if (ctx instanceof Response) return ctx;
  const { admin, user } = ctx;

  const bodyRes = await readJson<Record<string, unknown>>(req);
  if (!bodyRes.ok) return bodyRes.response;
  const { place_id: placeId, before } = bodyRes.body;
  if (!isUuid(placeId)) return json({ ok: false, error: "place_id must be a Mesita place id" }, 400);
  if (before != null && (typeof before !== "string" || !/^po_[A-Za-z0-9]+$/.test(before))) {
    return json({ ok: false, error: "before must be a payout id" }, 400);
  }

  const access = await requirePlaceAccess(admin, user, placeId);
  if (access instanceof Response) return access;
  if (!canManage(access.role)) return ownerOnly();

  const key = paymentsStripeKey();
  // A missing platform key is Mesita's fault, not the owner having no account (MESITA-6164).
  if (!key) return json({ ok: true, state: "stripe_error" });
  const account = await readAccount(admin, placeId);
  const usable = account && account.livemode === paymentsLivemode() ? account.stripe_account_id : null;
  const stripe = stripeClient(key);
  const first = typeof before !== "string";
  const [answer, analytics] = await Promise.all([
    readPayouts(stripe, usable, first ? null : before),
    first && usable ? readPayoutsAnalytics(stripe, usable) : null,
  ]);
  return json({ ok: true, ...answer, ...(analytics && answer.state === "ok" ? { analytics } : {}) });
});
