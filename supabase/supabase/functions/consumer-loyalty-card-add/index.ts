// Supabase Edge Function — consumer-loyalty-card-add
//
// MESITA-3582: the place screen's "Add card to Wallet". Pins the place's
// Loyalty Card to the signed-in guest's Wallet with $0 (wallet_loyalty_cards).
// Pinning twice is fine: it answers already: true and changes nothing.
//
// Body: { place_id: uuid }
// Response: { ok: true, already: boolean }
//   400 (not a place id) · 401 sign_in · 404 (no such place)
//   409 loyalty_cards_off (MESITA-3610, Pato: "if the place doesn't enable
//   Loyalty Cards, the Loyalty Card cannot be enabled from the consumer app") · 500

import "jsr:@supabase/functions-js/edge-runtime.d.ts";
import { json, readJson, serveJson } from "../_shared/core/http.ts";
import { requireConsumerRequest } from "../_shared/core/request.ts";
import { COMMERCE_ENDED_GUEST, commerceEnded } from "../_shared/business/commerce-accounts.ts";
import { isUuid } from "../_shared/places/place-id.ts";
import { readVoucherPlace } from "../_shared/wallet/wallet.ts";
import { readSettings } from "../_shared/business/payments-settings.ts";
import { pinLoyaltyCard } from "../_shared/wallet/loyalty-cards.ts";

serveJson("consumer-loyalty-card-add", async (req) => {
  const ctx = await requireConsumerRequest(req, { signIn: "Sign in to add a card" });
  if (ctx instanceof Response) return ctx;
  const { admin, user } = ctx;
  const bodyRes = await readJson<Record<string, unknown>>(req);
  if (!bodyRes.ok) return bodyRes.response;
  const placeId = bodyRes.body.place_id;
  if (!isUuid(placeId)) return json({ ok: false, error: "place_id must be a Mesita place id" }, 400);

  const placeRes = await readVoucherPlace(admin, placeId);
  if (!placeRes.ok) return json({ ok: false, error: placeRes.error }, 500);
  if (!placeRes.place) return json({ ok: false, error: "Place not found" }, 404);
  const settings = await readSettings(admin, placeId);
  if (!settings.loyalty_cards) {
    if (await commerceEnded(admin, placeId)) return json(COMMERCE_ENDED_GUEST, 409);
    return json({ ok: false, code: "loyalty_cards_off", error: "This place doesn't use Loyalty Cards." }, 409);
  }

  const { data, error } = await pinLoyaltyCard(admin, user.id, placeId);
  if (error) return json({ ok: false, error: `loyalty_cards: ${error.message}` }, 500);
  const already = (data ?? []).length === 0;
  console.log("[consumer-loyalty-card-add]", JSON.stringify({ outcome: already ? "already" : "added" }));
  return json({ ok: true, already });
});
