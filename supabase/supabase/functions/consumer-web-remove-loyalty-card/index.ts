// Supabase Edge Function — consumer-web-remove-loyalty-card
//
// MESITA-3582: takes a pinned $0 Loyalty Card off the signed-in guest's
// Wallet. A card that holds money (Available or Pending) stays: it is shown
// by its entries, not the pin, so the pin is kept and the call answers 409
// has_credit. Removing a card that is not pinned answers ok.
//
// Body: { place_id: uuid }
// Response: { ok: true }
//   400 (not a place id) · 401 sign_in · 409 has_credit · 500

import "jsr:@supabase/functions-js/edge-runtime.d.ts";
import { json, readJson, serveJson } from "../_shared/core/http.ts";
import { requireConsumerRequest } from "../_shared/core/request.ts";
import { balanceAt } from "../_shared/wallet/loyalty-cards.ts";
import { isUuid } from "../_shared/places/place-id.ts";
import { paymentsLivemode } from "../_shared/integrations/stripe/stripe.ts";

serveJson("consumer-web-remove-loyalty-card", async (req) => {
  const ctx = await requireConsumerRequest(req, { signIn: "Sign in to remove a card" });
  if (ctx instanceof Response) return ctx;
  const { admin, user } = ctx;
  const bodyRes = await readJson<Record<string, unknown>>(req);
  if (!bodyRes.ok) return bodyRes.response;
  const placeId = bodyRes.body.place_id;
  if (!isUuid(placeId)) return json({ ok: false, error: "place_id must be a Mesita place id" }, 400);

  const userId = user.id;
  const bal = await balanceAt(admin, userId, placeId, paymentsLivemode());
  if (!bal.ok) return json({ ok: false, error: bal.error }, 500);
  if (bal.cents !== 0) {
    return json({ ok: false, code: "has_credit", error: "This card has credit, so it stays in your Wallet" }, 409);
  }
  const { error } = await admin.from("wallet_loyalty_cards").delete().eq("consumer_id", userId).eq("place_id", placeId);
  if (error) return json({ ok: false, error: `loyalty_cards: ${error.message}` }, 500);
  console.log("[consumer-web-remove-loyalty-card]", JSON.stringify({ outcome: "removed" }));
  return json({ ok: true });
});
