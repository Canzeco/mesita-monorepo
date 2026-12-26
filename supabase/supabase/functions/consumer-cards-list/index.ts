// Supabase Edge Function — consumer-cards-list
//
// MESITA-3523: the signed-in guest's saved cards, read from Stripe (their
// platform customer, _shared/wallet/cards.ts). A guest with no customer yet has no
// cards and gets none created by a read.
//
// Body: {}
// Response: { ok: true, test_mode, cards: [{ id, brand, last4, exp_month,
//             exp_year }], pay_method: card|apple_pay|google_pay|null }
//   pay_method (MESITA-4526): the guest's default way to pay; checkout
//   preselects a stored Apple Pay / Google Pay from it.
//   publishable_key (MESITA-6091): Stripe.js's key for this universe, or null;
//   the browser asks Stripe whether Google Pay works before offering it.
//   401 sign_in · 503 payments_unavailable (Stripe not configured) · 502 cards_failed

import "jsr:@supabase/functions-js/edge-runtime.d.ts";
import { serveJson } from "../_shared/core/http.ts";
import { requireConsumerRequest } from "../_shared/core/request.ts";
import { listGuestCards } from "../_shared/wallet/cards.ts";

serveJson("consumer-cards-list", async (req) => {
  const ctx = await requireConsumerRequest(req, { signIn: "Sign in to see your cards" });
  if (ctx instanceof Response) return ctx;
  return await listGuestCards(ctx);
});
