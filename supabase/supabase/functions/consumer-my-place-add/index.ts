// Supabase Edge Function — consumer-my-place-add
//
// MESITA-8062: Mesita Mini scanned a place's QR or opened its link. Adds the
// place to the guest's own places: its credits card, its visits card, or both.
// Asking again is safe. docs/functions/my-places.md.
//
// Body: { place_id: uuid, source: "scan" | "link" }
// Response: { ok: true, outcome: "added" | "already",
//             place: { place_id, name, photo_url },
//             credits_card, visits_card: "added" | "already" | "off" | "not_ready" }
//   400 bad_request · 401 sign_in · 404 place_not_found
//   409 place_has_no_card · commerce_account_terminated · profile_needed { missing }
//   503 try_again (the switches could not be read) · not_ready; nothing was written
//   500 visits_card_failed { retryable: true, credits_card, visits_card }
//   500 add_failed { retryable: true }

import "jsr:@supabase/functions-js/edge-runtime.d.ts";
import { json, readJson, serveJson } from "../_shared/core/http.ts";
import { requireConsumerRequest } from "../_shared/core/request.ts";
import { errorMessage } from "../_shared/core/errors.ts";
import { commerceEnded } from "../_shared/business/commerce-accounts.ts";
import { readSettings } from "../_shared/business/payments-settings.ts";
import { paymentsLivemode } from "../_shared/integrations/stripe/stripe.ts";
import { addMyPlace } from "../_shared/my-places/add.ts";
import { readOwnPlaces } from "../_shared/my-places/own.ts";
import { isUuid } from "../_shared/places/place-id.ts";
import { readRewardsGate } from "../_shared/rewards/gate.ts";
import { checkJoin, writeJoin } from "../_shared/rewards/join.ts";
import { readMembership, readRewardPlace, readRewardSettings } from "../_shared/rewards/rewards.ts";
import { pinLoyaltyCard } from "../_shared/wallet/loyalty-cards.ts";

const FN = "consumer-my-place-add";

serveJson("consumer-my-place-add", async (req) => {
  const ctx = await requireConsumerRequest(req, { signIn: "Sign in to add this place" });
  if (ctx instanceof Response) return ctx;
  const { env, admin, user, testGuest } = ctx;
  const bodyRes = await readJson<Record<string, unknown>>(req);
  if (!bodyRes.ok) return bodyRes.response;
  const { place_id: placeId, source } = bodyRes.body;
  if (!isUuid(placeId)) return json({ ok: false, code: "bad_request", error: "place_id must be a Mesita place id" }, 400);
  if (source !== "scan" && source !== "link") return json({ ok: false, code: "bad_request", error: "source must be scan or link" }, 400);

  const join = { fnName: FN, env, admin };
  const card = { placeId, userId: user.id };
  try {
    const rewardPlace = await readRewardPlace(admin, placeId);
    const { res, log } = await addMyPlace({
      readPlace: () => Promise.resolve(rewardPlace && { place_id: rewardPlace.id, name: rewardPlace.name, photo_url: rewardPlace.photo }),
      creditsOn: async () => (await readSettings(admin, placeId)).loyalty_cards,
      visitsOn: async () => {
        const gate = await readRewardsGate(admin, placeId);
        if (!gate) return null;
        return gate.on && rewardPlace?.open === true && (await readRewardSettings(admin, placeId)).enabled;
      },
      isMember: async () => {
        const m = await readMembership(admin, { placeId, consumerId: user.id });
        return m !== null && m.left_at === null;
      },
      isOwn: async () => (await readOwnPlaces(admin, user.id, paymentsLivemode(), placeId)).length > 0,
      commerceEnded: () => commerceEnded(admin, placeId),
      checkJoin: () => checkJoin(join, { ...card, testGuest }),
      pin: async () => {
        const { data, error } = await pinLoyaltyCard(admin, user.id, placeId);
        if (error) throw new Error(`loyalty_cards: ${error.message}`);
        return (data ?? []).length > 0;
      },
      join: (secret) => writeJoin(join, secret, card),
    }, { testGuest });
    console[log.error ? "error" : "log"](`[${FN}]`, JSON.stringify({ place_id: placeId, source, ...log }));
    return res;
  } catch (err) {
    const requestId = crypto.randomUUID();
    console.error(`[${FN}]`, JSON.stringify({ request_id: requestId, place_id: placeId, source, outcome: "add_failed", error: errorMessage(err) }));
    return json({ ok: false, code: "add_failed", error: "Couldn't add this place. Try again.", retryable: true, request_id: requestId }, 500);
  }
});
