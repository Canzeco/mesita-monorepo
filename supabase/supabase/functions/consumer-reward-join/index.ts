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
import { checkJoin, writeJoin } from "../_shared/rewards/join.ts";

serveJson("consumer-reward-join", async (req) => {
  const ctx = await requireConsumerRequest(req, { signIn: "Sign in to get your card" });
  if (ctx instanceof Response) return ctx;
  const { env, admin, user, testGuest } = ctx;
  const bodyRes = await readJson<Record<string, unknown>>(req);
  if (!bodyRes.ok) return bodyRes.response;
  const placeId = bodyRes.body.place_id;
  if (!isUuid(placeId)) return json({ ok: false, error: "place_id must be a Mesita place id" }, 400);
  const join = { fnName: "consumer-reward-join", env, admin };
  try {
    const secret = await checkJoin(join, { placeId, userId: user.id, testGuest });
    if (secret instanceof Response) return secret;
    const joined = await writeJoin(join, secret, { placeId, userId: user.id });
    return joined instanceof Response ? joined : json({ ok: true, ...joined });
  } catch (err) {
    return failWithRequestId("consumer-reward-join", "Couldn't get your card. Try again.", err);
  }
});
