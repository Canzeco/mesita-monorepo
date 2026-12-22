// Supabase Edge Function — consumer-reward-card-get
//
// MESITA-7703: one place's Rewards card, as rewards.mesita.ai draws it. With
// no session it is the place's card to join; signed in, `member` is the
// guest's own card with its one QR.
//
// Body: { place_id: uuid }
// Response: { ok: true, place: { id, name, slug, photo },
//             card: { enabled, visits_to_fill, reward_line, powered_by },
//             member: { visits, visits_to_fill, cycle, full, joined_at, code, url } | null }
//   404 not_available | no_card (no such place, or its card is off; a member
//   with a full card still sees it)

import "jsr:@supabase/functions-js/edge-runtime.d.ts";
import { failWithRequestId, json, readJson, serveJson } from "../_shared/core/http.ts";
import { capabilityOn, capabilityRefusal } from "../_shared/core/capabilities.ts";
import { consumerOrAnonymousRequest } from "../_shared/core/request.ts";
import { isUuid } from "../_shared/places/place-id.ts";
import { cardCodeSecret } from "../_shared/rewards/card-code.ts";
import { cardShown, memberView, poweredBy, readMembership, readRewardPlace, readRewardSettings } from "../_shared/rewards/rewards.ts";

serveJson("consumer-reward-card-get", async (req) => {
  const ctx = await consumerOrAnonymousRequest(req);
  if (ctx instanceof Response) return ctx;
  const { env, admin, user } = ctx;
  const off = await capabilityRefusal(admin, "rewards");
  if (off) return off;
  const bodyRes = await readJson<Record<string, unknown>>(req);
  if (!bodyRes.ok) return bodyRes.response;
  const placeId = bodyRes.body.place_id;
  if (!isUuid(placeId)) return json({ ok: false, error: "place_id must be a Mesita place id" }, 400);

  try {
    const [place, settings, row] = await Promise.all([
      readRewardPlace(admin, placeId),
      readRewardSettings(admin, placeId),
      user ? readMembership(admin, { placeId, consumerId: user.id }) : null,
    ]);
    const m = row && row.left_at === null ? row : null;
    if (!place || !cardShown(settings, m)) return json({ ok: false, code: "no_card", error: "This place has no card right now." }, 404);
    return json({
      ok: true,
      place: { id: place.id, name: place.name, slug: place.slug, photo: place.photo },
      card: { enabled: settings.enabled, visits_to_fill: settings.visits_to_fill, reward_line: settings.reward_line, powered_by: poweredBy(place, await capabilityOn(admin, "premier")) },
      member: m ? await memberView(cardCodeSecret(env.serviceKey), m) : null,
    });
  } catch (err) {
    return failWithRequestId("consumer-reward-card-get", "Couldn't load the card. Try again.", err);
  }
});
