// consumer-web-start-premier-refill's work past the door and the body parse
// (MESITA-5448): the checks, the purchase row and the Upgrade's Stripe Checkout.

import { json } from "../core/http.ts";
import type { UserRequest } from "../core/request.ts";
import { PREMIER_CURRENCY } from "./boost.ts";
import {
  checkRefill,
  expireOpenRefill,
  insertRefillPurchase,
  REFILL_PACK_CENTS,
  REFILL_PACK_DAYS,
  REFILL_REFUSED,
  refillCheckoutParams,
  refillNotice,
  type RefillStart,
  setRefillSession,
} from "./premier-purchase.ts";
import { boostLivemode, boostStripeKey, stripeClient } from "../integrations/stripe/stripe.ts";
import { ensureCustomer } from "./boost-writes.ts";

/** The Checkout url (and notice), a refusal, or the 502 after cleanup. */
export async function startRefill(ctx: UserRequest, start: RefillStart): Promise<Response> {
  const { admin, user } = ctx;
  const userId = user.id;

  const check = await checkRefill(admin, start.placeId, start.tier);
  if (check.result !== "ok") {
    const code = check.code ?? "not_found";
    return json({ ok: false, code, error: REFILL_REFUSED[code] ?? "This place can't take an Upgrade right now." });
  }

  const key = boostStripeKey();
  if (!key) return json({ ok: false, code: "stripe_unavailable", error: REFILL_REFUSED.stripe_unavailable }, 503);
  const stripe = stripeClient(key);
  const livemode = boostLivemode();

  const { data: row, error: insertErr } = await insertRefillPurchase(admin, {
    consumer_id: userId,
    place_id: start.placeId,
    tier: start.tier,
    days: REFILL_PACK_DAYS,
    amount_cents: REFILL_PACK_CENTS[start.tier],
    currency: PREMIER_CURRENCY,
    livemode,
  });
  if (insertErr || !row) return json({ ok: false, error: `purchase_insert: ${insertErr?.message ?? "no row"}` }, 500);
  const purchaseId = row.id as string;

  try {
    const customer = await ensureCustomer(admin, stripe, userId, user.email ?? null, livemode);
    const session = await stripe(
      "POST",
      "checkout/sessions",
      refillCheckoutParams({
        customer,
        purchaseId,
        placeId: start.placeId,
        consumerId: userId,
        tier: start.tier,
        placeName: check.name ?? "Mesita place",
        returnUrl: start.returnUrl,
        nowSec: Math.floor(Date.now() / 1000),
      }),
      { idempotencyKey: `refill-checkout:${purchaseId}` },
    );
    const sessionId = String(session.id ?? "");

    // Settling finds the Checkout through this id, so a purchase without it
    // is a payment nobody can grant: retried once, then the session is
    // expired and no url is sent.
    for (let attempt = 0; attempt < 2; attempt++) {
      const { error } = await setRefillSession(admin, purchaseId, sessionId);
      if (!error) {
        const notice = refillNotice(check, start.tier);
        return json({ ok: true, url: session.url, ...(notice ? { notice } : {}) });
      }
      console.error(`[consumer-web-start-premier-refill] session_write attempt ${attempt + 1}:`, error.message);
    }
    try {
      await stripe("POST", `checkout/sessions/${encodeURIComponent(sessionId)}/expire`);
    } catch (err) {
      console.error("[consumer-web-start-premier-refill] expire_failed", JSON.stringify({ purchase_id: purchaseId, session_id: sessionId, error: String(err) }));
    }
  } catch (err) {
    console.error("[consumer-web-start-premier-refill]", err);
  }
  await expireOpenRefill(admin, purchaseId);
  const requestId = crypto.randomUUID();
  console.error("[consumer-web-start-premier-refill] checkout_failed", JSON.stringify({ request_id: requestId, purchase_id: purchaseId }));
  return json({ ok: false, error: "Couldn't open checkout. Try again.", request_id: requestId }, 502);
}
