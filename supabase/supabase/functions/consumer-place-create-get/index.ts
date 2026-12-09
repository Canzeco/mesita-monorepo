// Supabase Edge Function — consumer-place-create-get
//
// MESITA-5180: the paid add's return screen and its pricing.
//   {} | { google_place_id } → { ok, paid, price_cents, currency: "usd",
//                                (MESITA-6390: + flow_id, the add flow, when
//                                the body sent its own `flow_id` or asked
//                                `start_flow: true`; a paid answer writes
//                                tier_shown on it, a free one add_started.
//                                A body with neither writes nothing.)
//                                (MESITA-6354: Admin › Pricing's prices, one
//                                per product in every country, MESITA-6388;
//                                google_place_id is accepted and ignored,
//                                MESITA-6405)
//                                no_refund: { en, es } }: no_refund is
//                                money_config.checkout_copy.place_no_refund
//                                (MESITA-5670), its default with none stored.
//                                With genesis_premier_plans on, also
//                                options: [{ plan: 0 | 1 | 2, place_cents,
//                                plan_cents, total_cents, currency,
//                                recommended }]: the place only, + a year of
//                                Pro, + a year of Max; Pro recommended
//                                (MESITA-5712). With premier_subscriptions
//                                on (MESITA-6466) the options are always
//                                there, Standard (plan 0) recommended, Pro
//                                and Max with renews: true, renewal_cents
//                                and renews_on (YYYY-MM-DD), and the body
//                                adds mode: "subscription", partner_codes:
//                                false
//   { row_id }               → the caller's own row, advanced first: open →
//                              paid when Stripe says paid, paid → creating
//                              with the create run past the answer (H2)
//   { row_id, cancel: true } → Checkout's cancel return: the session and the
//                              row expire (or the row moves to paid if
//                              Stripe completed it, F12)
// Row answer: { ok, status, amount_cents, currency: "usd", name, place: { id, slug } | null,
//   plan?: { tier: 1 | 2, status, place_cents, plan_cents, renews? } } (plan only on a
//   row that bought one; its status: pending → granted, or refunded when the
//   plan could not start). A created row's owed plan is started past the answer.
// Another guest's row, or none, is 404 `not_found`. Rows of the other Stripe
// mode are read, never moved (C2).

import "jsr:@supabase/functions-js/edge-runtime.d.ts";
import { json, readJsonOr, serveJson } from "../_shared/core/http.ts";
import { requireConsumerRequest } from "../_shared/core/request.ts";
import { runInBackground } from "../_shared/core/background.ts";
import { isUuid } from "../_shared/places/place-id.ts";
import { boostLivemode, boostStripeKey, stripeClient } from "../_shared/integrations/stripe/stripe.ts";
import { placeCreatePricing } from "../_shared/places/place-create-checkout.ts";
import {
  advanceForPoll,
  logEvent,
  supabasePlaceCreateDb,
  supabasePlaceDeps,
  viewOf,
} from "../_shared/places/place-create-payment.ts";

const NOT_FOUND = { ok: false, code: "not_found", error: "We couldn't find that payment." };

serveJson("consumer-place-create-get", async (req) => {
  const ctx = await requireConsumerRequest(req);
  if (ctx instanceof Response) return ctx;
  const { admin, user } = ctx;

  const body = await readJsonOr<Record<string, unknown>>(req, {});
  if (body.row_id === undefined || body.row_id === null) {
    // MESITA-6405: one price in every country; a google_place_id changes nothing.
    return json(await placeCreatePricing(admin, { userId: user.id, sentFlowId: body.flow_id, startFlow: body.start_flow === true }));
  }
  if (!isUuid(body.row_id)) return json(NOT_FOUND, 404);

  const db = supabasePlaceCreateDb(admin);
  const places = supabasePlaceDeps(admin);
  let row = await db.get(body.row_id);
  // Only the caller's own rows; a stranger's answers exactly like none.
  if (!row || row.consumer_id !== user.id) return json(NOT_FOUND, 404);

  const key = boostStripeKey();
  if (key) {
    try {
      row = await advanceForPoll(db, stripeClient(key), places, row, {
        livemode: boostLivemode(),
        nowMs: Date.now(),
        cancel: body.cancel === true,
        background: runInBackground,
      });
    } catch (err) {
      // The guest sees the row as it stands; the next poll or the cron moves it.
      logEvent("poll_failed", { row_id: row.id, error: String(err) }, "error");
    }
  }
  return json(await viewOf(places, row));
});
