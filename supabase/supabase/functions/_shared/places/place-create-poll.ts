// The return poll's door wiring (MESITA-7822): one step for a payment row,
// then the guest's view of it. consumer-place-create-get,
// consumer-place-create-anonymous-get and business-place-create's status
// action (_shared/business/add-tier-step.ts) answer a `row_id` through it.
// Each door keeps its own row lookup and ownership check. The step itself
// and the view are place-create-payment.ts, which takes its Stripe client and
// clock injected; this module reads them from the environment.

import { json } from "../core/http.ts";
import { runInBackground } from "../core/background.ts";
import { boostLivemode, boostStripeKey, stripeClient } from "../integrations/stripe/stripe.ts";
import { advanceForPoll, viewOf } from "./place-create-payment.ts";
import { logEvent, type PlaceCreateDb, type PlaceCreateRow, type PlaceDeps } from "./place-create-row.ts";

/** The 404 body of a row that is not the caller's, or of none. */
export const NOT_FOUND = { ok: false, code: "not_found", error: "We couldn't find that payment." };

/** Advances the caller's row one step and answers its view. With no Stripe
 *  key, or when the step throws, the caller sees the row as it stands: the
 *  next poll or the cron moves it. `door` is added to the `poll_failed` log
 *  only when given. */
export async function pollPlaceCreateRow(
  db: PlaceCreateDb,
  places: PlaceDeps,
  row: PlaceCreateRow,
  opts: { cancel: boolean; door?: string },
): Promise<Response> {
  let cur = row;
  const key = boostStripeKey();
  if (key) {
    try {
      cur = await advanceForPoll(db, stripeClient(key), places, cur, {
        livemode: boostLivemode(),
        nowMs: Date.now(),
        cancel: opts.cancel,
        background: runInBackground,
      });
    } catch (err) {
      const fields = opts.door ? { row_id: cur.id, door: opts.door, error: String(err) } : { row_id: cur.id, error: String(err) };
      logEvent("poll_failed", fields, "error");
    }
  }
  return json(await viewOf(places, cur));
}
