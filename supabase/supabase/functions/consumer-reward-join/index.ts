// Supabase Edge Function — consumer-reward-join
//
// MESITA-7703: a signed-in guest takes a place's Rewards card. Joining needs
// a first name and a year of birth on the profile (consumer-profile-update
// holds the age floor); never sex, never Instagram. A guest who left gets the
// same card back with the count it had.
//
// Body: { place_id: uuid }
// Response: { ok: true, outcome: joined | rejoined | already,
//             member: { visits, visits_to_fill, cycle, full, joined_at, code, url } }
//   401 sign_in · 404 not_available | no_card
//   409 profile_needed { missing: ["first_name" | "birth_year"] }
//   503 try_again | not_ready (the signing key is not set; nothing was written)

import "jsr:@supabase/functions-js/edge-runtime.d.ts";
import { failWithRequestId, json, readJson, serveJson } from "../_shared/core/http.ts";
import { requireConsumerRequest } from "../_shared/core/request.ts";
import { isUuid } from "../_shared/places/place-id.ts";
import { openGate, requireCardSecret } from "../_shared/rewards/gate.ts";
import { readJoinProfile } from "../_shared/rewards/guests.ts";
import { passChanged } from "../_shared/rewards/pass-notify.ts";
import { callRewardRpc, memberView, profileMissing, readMembership } from "../_shared/rewards/rewards.ts";

serveJson("consumer-reward-join", async (req) => {
  const ctx = await requireConsumerRequest(req, { signIn: "Sign in to get your card" });
  if (ctx instanceof Response) return ctx;
  const { env, admin, user, testGuest } = ctx;
  const bodyRes = await readJson<Record<string, unknown>>(req);
  if (!bodyRes.ok) return bodyRes.response;
  const placeId = bodyRes.body.place_id;
  if (!isUuid(placeId)) return json({ ok: false, error: "place_id must be a Mesita place id" }, 400);
  const gate = await openGate(admin, placeId);
  if (gate instanceof Response) return gate;
  // The test guest holds no card: it would count in a place's Members.
  if (testGuest) return json({ ok: false, code: "no_card", error: "This place has no card right now." }, 404);
  // Before any write: a card nobody can sign must not be joined.
  const secret = requireCardSecret("consumer-reward-join");
  if (secret instanceof Response) return secret;

  try {
    const missing = profileMissing(await readJoinProfile(admin, user.id));
    if (missing.length) return json({ ok: false, code: "profile_needed", error: "Tell us a little about you first", missing }, 409);
    const r = await callRewardRpc(admin, "reward_join", { p_place_id: placeId, p_consumer_id: user.id });
    const outcome = String(r.outcome);
    console.log("[consumer-reward-join]", JSON.stringify({ outcome, place_id: placeId }));
    if (outcome === "off") return json({ ok: false, code: "no_card", error: "This place has no card right now." }, 404);
    if (outcome === "no_guest") return json({ ok: false, code: "profile_needed", error: "Tell us a little about you first", missing: ["first_name", "birth_year"] }, 409);
    const m = await readMembership(admin, { placeId, consumerId: user.id });
    if (!m) throw new Error("reward_join: no card after joining");
    // A card that came back may still be in a wallet, as a left one.
    if (outcome === "rejoined") passChanged({ fnName: "consumer-reward-join", env, admin }, { id: m.id });
    return json({ ok: true, outcome, member: await memberView(secret, m) });
  } catch (err) {
    return failWithRequestId("consumer-reward-join", "Couldn't get your card. Try again.", err);
  }
});
