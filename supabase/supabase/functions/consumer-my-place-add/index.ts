// Supabase Edge Function — consumer-my-place-add
//
// MESITA-8062, MESITA-8189: the guest scanned a place's QR or opened its link.
// Adds the place to the guest's own places when it is a Mesita Partner: it
// accepts prepayments now. Asking again is safe. docs/functions/my-places.md.
//
// Body: { place_id: uuid, source: "scan" | "link" }
// Response: { ok: true, outcome: "added" | "already",
//             place: { place_id, name, photo_url },
//             credits_card: "added" | "already" | "off",
//             visits_card: "off" (always; older apps read it) }
//   400 bad_request · 401 sign_in · 404 place_not_found
//   409 place_has_no_card (no prepayments now) · commerce_account_terminated
//   500 add_failed { retryable: true }

import "jsr:@supabase/functions-js/edge-runtime.d.ts";
import { json, readJson, serveJson } from "../_shared/core/http.ts";
import { requireConsumerRequest } from "../_shared/core/request.ts";
import { errorMessage } from "../_shared/core/errors.ts";
import { commerceEnded } from "../_shared/business/commerce-accounts.ts";
import { paymentsLivemode } from "../_shared/integrations/stripe/stripe.ts";
import { addMyPlace } from "../_shared/my-places/add.ts";
import { readOwnPlaces } from "../_shared/my-places/own.ts";
import { isUuid } from "../_shared/places/place-id.ts";
import { GUEST_VISIBLE_STATE } from "../_shared/places/place-read.ts";
import { pinLoyaltyCard } from "../_shared/wallet/loyalty-cards.ts";
import { voucherOffer } from "../_shared/wallet/vouchers.ts";
import { readVoucherPlace } from "../_shared/wallet/wallet.ts";

const FN = "consumer-my-place-add";

serveJson("consumer-my-place-add", async (req) => {
  const ctx = await requireConsumerRequest(req, { signIn: "Sign in to add this place" });
  if (ctx instanceof Response) return ctx;
  const { admin, user } = ctx;
  const bodyRes = await readJson<Record<string, unknown>>(req);
  if (!bodyRes.ok) return bodyRes.response;
  const { place_id: placeId, source } = bodyRes.body;
  if (!isUuid(placeId)) return json({ ok: false, code: "bad_request", error: "place_id must be a Mesita place id" }, 400);
  if (source !== "scan" && source !== "link") return json({ ok: false, code: "bad_request", error: "source must be scan or link" }, 400);

  const livemode = paymentsLivemode();
  try {
    const read = await readVoucherPlace(admin, placeId);
    if (!read.ok) throw new Error(read.error);
    const { place } = read;
    const { res, log } = await addMyPlace({
      readPlace: () => Promise.resolve(place && { place_id: place.id, name: place.name, photo_url: place.photo ?? null }),
      acceptsPrepayments: async () => place?.state === GUEST_VISIBLE_STATE && (await voucherOffer(admin, place, null, livemode)).vouchers_on_sale,
      isOwn: async () => (await readOwnPlaces(admin, user.id, livemode, placeId)).length > 0,
      commerceEnded: () => commerceEnded(admin, placeId),
      pin: async () => {
        const { data, error } = await pinLoyaltyCard(admin, user.id, placeId);
        if (error) throw new Error(`loyalty_cards: ${error.message}`);
        return (data ?? []).length > 0;
      },
    });
    console.log(`[${FN}]`, JSON.stringify({ place_id: placeId, source, ...log }));
    return res;
  } catch (err) {
    const requestId = crypto.randomUUID();
    console.error(`[${FN}]`, JSON.stringify({ request_id: requestId, place_id: placeId, source, outcome: "add_failed", error: errorMessage(err) }));
    return json({ ok: false, code: "add_failed", error: "Couldn't add this place. Try again.", retryable: true, request_id: requestId }, 500);
  }
});
