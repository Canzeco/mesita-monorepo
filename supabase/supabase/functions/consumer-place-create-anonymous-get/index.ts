// Supabase Edge Function — consumer-place-create-anonymous-get
//
// MESITA-6612: the guest web's Add a place with no sign-in — its pricing and
// its return screen (consumer-place-create-anonymous-start opens the
// Checkout).
//   {}                       → { ok, paid, price_cents, currency: "usd",
//                                no_refund: { en, es } } (+ options, mode,
//                                partner_codes as consumer-place-create-get):
//                                the same read, Admin › Pricing's price; no
//                                add flow is written.
//   { row_id }               → that anonymous row, advanced first: open →
//                              paid when Stripe says paid, paid → creating
//                              with the create run past the answer
//   { row_id, cancel: true } → Checkout's cancel return: the session and the
//                              row expire (or the row moves to paid if
//                              Stripe completed it)
// Row answer: { ok, status, amount_cents, currency: "usd", name,
//   place: { id, slug } | null }. Only a row the anonymous door opened is
// read: consumer_id null AND its own Checkout session's metadata names this
// row and no payer (consumer_id is ON DELETE SET NULL, so a deleted guest's
// row is null too; its session still names the guest). A guest's own row, a
// deleted guest's, one with no session, an unreadable session, or none is 404
// `not_found`. The row id (a random uuid, only in the Checkout's return
// address) is the capability. A row of the other Stripe mode cannot be
// checked with this mode's key, so it is 404 too.
// A row column marking the anonymous door (a migration) is the follow-up
// that drops this Stripe read.
//
// verify_jwt = true (the publishable key's JWT); no session is read.

import "jsr:@supabase/functions-js/edge-runtime.d.ts";
import { json, readJsonOr, serveJson } from "../_shared/core/http.ts";
import { openRequest } from "../_shared/core/request.ts";
import { runInBackground } from "../_shared/core/background.ts";
import { isUuid } from "../_shared/places/place-id.ts";
import {
  boostLivemode,
  boostStripeKey,
  stripeClient,
} from "../_shared/integrations/stripe/stripe.ts";
import { placeCreatePricing } from "../_shared/places/place-create-checkout.ts";
import {
  advanceForPoll,
  logEvent,
  openedAnonymously,
  supabasePlaceCreateDb,
  supabasePlaceDeps,
  viewOf,
} from "../_shared/places/place-create-payment.ts";

const NOT_FOUND = {
  ok: false,
  code: "not_found",
  error: "We couldn't find that payment.",
};

serveJson("consumer-place-create-anonymous-get", async (req) => {
  const ctx = openRequest(req);
  if (ctx instanceof Response) return ctx;
  const { admin } = ctx;

  const body = await readJsonOr<Record<string, unknown>>(req, {});
  if (body.row_id === undefined || body.row_id === null) {
    return json(await placeCreatePricing(admin));
  }
  if (!isUuid(body.row_id)) return json(NOT_FOUND, 404);

  const db = supabasePlaceCreateDb(admin);
  const places = supabasePlaceDeps(admin);
  let row = await db.get(body.row_id);
  // Only a row the anonymous door opened: a guest's own row, or a deleted
  // guest's (consumer_id SET NULL), answers exactly like none.
  if (!row || row.consumer_id !== null) return json(NOT_FOUND, 404);
  const key = boostStripeKey();
  if (!key) return json(NOT_FOUND, 404);
  const stripe = stripeClient(key);
  if (!(await openedAnonymously(stripe, row))) return json(NOT_FOUND, 404);

  try {
    row = await advanceForPoll(db, stripe, places, row, {
      livemode: boostLivemode(),
      nowMs: Date.now(),
      cancel: body.cancel === true,
      background: runInBackground,
    });
  } catch (err) {
    // The visitor sees the row as it stands; the next poll or the cron moves it.
    logEvent("poll_failed", { row_id: row.id, error: String(err) }, "error");
  }
  return json(await viewOf(places, row));
});
