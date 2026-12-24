// Supabase Edge Function — consumer-reward-leave
//
// MESITA-7703: the guest leaves a place's card. The card and its count stay,
// hidden: joining again brings the same card back. A guest can always leave,
// so this is the one Rewards door that asks no switch.
//
// Body: { place_id: uuid }
// Response: { ok: true, outcome: left | already }
//   401 sign_in · 404 no_card (never a member)

import "jsr:@supabase/functions-js/edge-runtime.d.ts";
import { failWithRequestId, json, readJson, serveJson } from "../_shared/core/http.ts";
import { requireConsumerRequest } from "../_shared/core/request.ts";
import { isUuid } from "../_shared/places/place-id.ts";
import { passChanged } from "../_shared/rewards/pass-notify.ts";
import { callRewardRpc } from "../_shared/rewards/rewards.ts";

serveJson("consumer-reward-leave", async (req) => {
  const ctx = await requireConsumerRequest(req, { signIn: "Sign in to leave this card" });
  if (ctx instanceof Response) return ctx;
  const { env, admin, user } = ctx;
  const bodyRes = await readJson<Record<string, unknown>>(req);
  if (!bodyRes.ok) return bodyRes.response;
  const placeId = bodyRes.body.place_id;
  if (!isUuid(placeId)) return json({ ok: false, error: "place_id must be a Mesita place id" }, 400);

  try {
    const r = await callRewardRpc(admin, "reward_leave", { p_place_id: placeId, p_consumer_id: user.id });
    console.log("[consumer-reward-leave]", JSON.stringify({ outcome: r.outcome, place_id: placeId }));
    if (r.outcome === "not_member") return json({ ok: false, code: "no_card", error: "You don't have this card." }, 404);
    if (r.outcome === "left") passChanged({ fnName: "consumer-reward-leave", env, admin }, { placeId, consumerId: user.id });
    return json({ ok: true, outcome: String(r.outcome) });
  } catch (err) {
    return failWithRequestId("consumer-reward-leave", "Couldn't leave the card. Try again.", err);
  }
});
