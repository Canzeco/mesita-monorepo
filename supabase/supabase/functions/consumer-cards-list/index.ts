// Supabase Edge Function — consumer-cards-list
//
// MESITA-3523: the signed-in guest's saved cards, read from Stripe (their
// platform customer, _shared/wallet/cards.ts). A guest with no customer yet has no
// cards and gets none created by a read.
//
// Body: {}
// Response: { ok: true, test_mode, cards: [{ id, brand, last4, exp_month,
//             exp_year, in_use }], pay_method: card|apple_pay|google_pay|null }
//   pay_method (MESITA-4526): the guest's default way to pay; checkout
//   preselects a stored Apple Pay / Google Pay from it.
//   publishable_key (MESITA-6091): Stripe.js's key for this universe, or null;
//   the browser asks Stripe whether Google Pay works before offering it.
//   401 sign_in · 503 payments_unavailable (Stripe not configured) · 502 cards_failed

import "jsr:@supabase/functions-js/edge-runtime.d.ts";
import { json, serveJson } from "../_shared/core/http.ts";
import { requireConsumerRequest } from "../_shared/core/request.ts";
import { readCustomer } from "../_shared/premier/boost.ts";
import { listCards, NO_CARD_IN_USE, readPayMethod } from "../_shared/wallet/cards.ts";
import { errorMessage } from "../_shared/core/errors.ts";
import { paymentsLivemode, paymentsPublishableKey, paymentsStripeKey, stripeClient } from "../_shared/integrations/stripe/stripe.ts";

serveJson("consumer-cards-list", async (req) => {
  const ctx = await requireConsumerRequest(req, { signIn: "Sign in to see your cards" });
  if (ctx instanceof Response) return ctx;
  const { admin, user } = ctx;
  const userId = user.id;
  const livemode = paymentsLivemode();
  const publishable_key = paymentsPublishableKey(livemode);

  const payMethodRead = readPayMethod(admin, userId);
  const customer = await readCustomer(admin, userId, livemode);
  if (!customer) return json({ ok: true, test_mode: !livemode, cards: [], publishable_key, pay_method: await payMethodRead });
  const key = paymentsStripeKey();
  if (!key) return json({ ok: false, code: "payments_unavailable", error: "Cards are not available right now" }, 503);
  try {
    const cards = await listCards(stripeClient(key), customer, NO_CARD_IN_USE);
    return json({ ok: true, test_mode: !livemode, cards, publishable_key, pay_method: await payMethodRead });
  } catch (err) {
    console.error("[consumer-cards-list]", JSON.stringify({ error: errorMessage(err) }));
    return json({ ok: false, code: "cards_failed", error: "Couldn't load your cards" }, 502);
  }
});
