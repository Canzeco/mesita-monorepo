// Supabase Edge Function — consumer-my-place-remove
//
// MESITA-8062: takes a place off the guest's own places (Mesita Mini): the
// visits card is left (coming back finds its count) and the credits card's pin
// is deleted, in one transaction. A place with credits, a bill or anything
// still moving stays, and nothing is written. The rule is SQL's
// (guest_own_place_remove). Removing a place that is not theirs answers ok.
//
// Body: { place_id: uuid }
// Response: { ok: true }
//   400 bad_request · 401 sign_in
//   409 has_history · card_owed · open_bill · purchase_open · refund_owed · bid_open · reservation_coming
//   500 remove_failed { retryable: true }; nothing was written

import "jsr:@supabase/functions-js/edge-runtime.d.ts";
import { json, readJson, serveJson } from "../_shared/core/http.ts";
import { requireConsumerRequest } from "../_shared/core/request.ts";
import { paymentsLivemode } from "../_shared/integrations/stripe/stripe.ts";
import { isUuid } from "../_shared/places/place-id.ts";
import { passChanged } from "../_shared/rewards/pass-notify.ts";

const FN = "consumer-my-place-remove";

/** What keeps the place there, in words. */
const KEPT: Record<string, string> = {
  open_bill: "You have an open bill here",
  purchase_open: "A purchase here is still being confirmed",
  bid_open: "You have an open bid here",
  reservation_coming: "You have a reservation coming up here",
  refund_owed: "Money for you from this place is on its way",
  card_owed: "Your visits card here is full. Use your reward first",
  has_history: "You have used credits or paid here, so this place stays",
};

serveJson("consumer-my-place-remove", async (req) => {
  const ctx = await requireConsumerRequest(req, { signIn: "Sign in to remove a place" });
  if (ctx instanceof Response) return ctx;
  const { env, admin, user } = ctx;
  const bodyRes = await readJson<Record<string, unknown>>(req);
  if (!bodyRes.ok) return bodyRes.response;
  const placeId = bodyRes.body.place_id;
  if (!isUuid(placeId)) return json({ ok: false, code: "bad_request", error: "place_id must be a Mesita place id" }, 400);

  const { data, error } = await admin.rpc("guest_own_place_remove", { p_consumer_id: user.id, p_place_id: placeId, p_livemode: paymentsLivemode() });
  const answer = data as { ok?: unknown; code?: unknown } | null;
  const code = typeof answer?.code === "string" ? answer.code : "";
  if (error || (answer?.ok !== true && !KEPT[code])) {
    const requestId = crypto.randomUUID();
    console.error(`[${FN}]`, JSON.stringify({ request_id: requestId, place_id: placeId, outcome: "remove_failed", error: error?.message ?? `unknown answer ${code}` }));
    return json({ ok: false, code: "remove_failed", error: "Couldn't remove this place. Try again.", retryable: true, request_id: requestId }, 500);
  }
  console.log(`[${FN}]`, JSON.stringify({ place_id: placeId, outcome: code || "removed" }));
  if (code) return json({ ok: false, code, error: KEPT[code] }, 409);
  // A left card may still be in a phone's wallet.
  passChanged({ fnName: FN, env, admin }, { placeId, consumerId: user.id });
  return json({ ok: true });
});
