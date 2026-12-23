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
// MESITA-7160: every Stripe account the owner may read answers (the current
// one, and the ones it replaced), merged; each payout carries `account`, the
// Commerce account and the Stripe account it belongs to. One account Stripe
// does not answer for leaves `incomplete: true`.
//
// MESITA-7762: a first page asked with `special: true` while the Special gate
// is on adds `from_mesita`, whatever the state: what Mesita paid the place
// ahead (payouts-from-mesita.ts), apart from Stripe's payouts and sums; null
// when it could not be read.
//
// Body: { place_id, special?: true, before?: the `next` of the page before, period?: 7d|30d|90d|all
//         (MESITA-6861: week|month from older builds; MESITA-6754: payouts created in it; the balance stays now; default all) }
// Response: { ok, state: ok|no_account|stripe_error, payouts?, next?,
//   accounts? (how many Commerce accounts the place has had), incomplete?, analytics?, from_mesita? }

import "jsr:@supabase/functions-js/edge-runtime.d.ts";
import { json, readJson, serveJson } from "../_shared/core/http.ts";
import { requireBusinessRequest } from "../_shared/core/request.ts";
import { canManage, ownerOnly, requirePlaceAccess } from "../_shared/business/place-access.ts";
import { isUuid } from "../_shared/places/place-id.ts";
import { paymentsLivemode, paymentsStripeKey, stripeClient } from "../_shared/integrations/stripe/stripe.ts";
import { readPayoutsAnalytics } from "../_shared/business/monitor.ts";
import { isPayoutCursor, type PayoutAccount, readAllPayouts } from "../_shared/business/payouts-all.ts";
import { readFromMesita } from "../_shared/business/payouts-from-mesita.ts";
import { isMonitorPeriod, periodSince } from "../_shared/business/monitor-period.ts";
import { readBoostPlace } from "../_shared/premier/boost.ts";

serveJson("business-place-payouts-get", async (req) => {
  const ctx = await requireBusinessRequest(req);
  if (ctx instanceof Response) return ctx;
  const { admin, user } = ctx;

  const bodyRes = await readJson<Record<string, unknown>>(req);
  if (!bodyRes.ok) return bodyRes.response;
  const { place_id: placeId, before, period, special } = bodyRes.body;
  if (period != null && !isMonitorPeriod(period)) return json({ ok: false, error: "period must be 7d, 30d, 90d or all" }, 400);
  if (!isUuid(placeId)) return json({ ok: false, error: "place_id must be a Mesita place id" }, 400);
  if (before != null && !isPayoutCursor(before)) {
    return json({ ok: false, error: "before must be the next of the page before" }, 400);
  }

  const access = await requirePlaceAccess(admin, user, placeId);
  if (access instanceof Response) return access;
  if (!canManage(access.role)) return ownerOnly();

  const first = before == null;
  let since: Date | null = null;
  if (isMonitorPeriod(period) && period !== "all") {
    const place = await readBoostPlace(admin, placeId);
    if (!place.ok) return json({ ok: false, error: place.error }, 500);
    since = periodSince(period, place.place?.timezone, new Date());
  }
  const fromMesita = first ? await readFromMesita(admin, { placeId, livemode: paymentsLivemode(), marker: special, since }) : undefined;
  const extra = fromMesita === undefined ? {} : { from_mesita: fromMesita };

  const key = paymentsStripeKey();
  // A missing platform key is Mesita's fault, not the owner having no account (MESITA-6164).
  if (!key) return json({ ok: true, state: "stripe_error", ...extra });
  // MESITA-7108: a former owner's payouts are not the new owner's to read;
  // place_payout_accounts leaves them out.
  const { data, error } = await admin.rpc("place_payout_accounts", { p_place_id: placeId, p_livemode: paymentsLivemode() });
  if (error) return json({ ok: false, error: `place_payout_accounts: ${error.message}` }, 500);
  const { count, stripe: accounts } = data as { count: number; stripe: PayoutAccount[] };
  const stripe = stripeClient(key);
  const [answer, analytics] = await Promise.all([
    readAllPayouts(stripe, accounts, first ? null : before, since),
    first && accounts.length ? readPayoutsAnalytics(stripe, accounts.map((a) => a.stripe_account_id), since) : null,
  ]);
  return json({ ok: true, ...answer, ...extra, accounts: count, ...(analytics && answer.state === "ok" ? { analytics } : {}) });
});
