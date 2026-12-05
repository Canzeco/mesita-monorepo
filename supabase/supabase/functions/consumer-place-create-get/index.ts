// Supabase Edge Function — consumer-place-create-get
//
// MESITA-5180: the paid add's return screen and its pricing.
//   {}                       → { ok, paid, price_cents, currency: "usd",
//                                no_refund: { en, es } }: no_refund is
//                                money_config.checkout_copy.place_no_refund
//                                (MESITA-5670), its default with none stored
//   { row_id }               → the caller's own row, advanced first: open →
//                              paid when Stripe says paid, paid → creating
//                              with the create run past the answer (H2)
//   { row_id, cancel: true } → Checkout's cancel return: the session and the
//                              row expire (or the row moves to paid if
//                              Stripe completed it, F12)
// Row answer: { ok, status, amount_cents, currency: "usd", name, place: { id, slug } | null }.
// Another guest's row, or none, is 404 `not_found`. Rows of the other Stripe
// mode are read, never moved (C2).

import "jsr:@supabase/functions-js/edge-runtime.d.ts";
import { json, readJsonOr, serveJson } from "../_shared/core/http.ts";
import { requireConsumerRequest } from "../_shared/core/request.ts";
import { runInBackground } from "../_shared/core/background.ts";
import { isUuid } from "../_shared/places/place-id.ts";
import { boostLivemode, boostStripeKey, stripeClient } from "../_shared/integrations/stripe/stripe.ts";
import { loadEnrichmentConfig } from "../_shared/enrich/enrichment-config.ts";
import { readPlaceNoRefund } from "../_shared/wallet/money-config.ts";
import {
  advanceForPoll,
  logEvent,
  PLACE_CREATE_CURRENCY,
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
    const [config, noRefund] = await Promise.all([loadEnrichmentConfig(admin), readPlaceNoRefund(admin)]);
    return json({
      ok: true,
      paid: config.enrichConsumerCreatePaid,
      price_cents: config.enrichConsumerCreatePriceCents,
      currency: PLACE_CREATE_CURRENCY,
      no_refund: noRefund,
    });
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
