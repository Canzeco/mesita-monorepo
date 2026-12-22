// Supabase Edge Function — business-rewards-get
//
// MESITA-7703: Business › Rewards. The place's card settings, the four
// numbers (Members, Visits, Cards filled, Rewards given) and the address its
// printed QR points at. Anyone on the place's team reads it.
//
// Body: { place_id: uuid }
// Response: { ok: true, place: { id, name, photo },
//             settings: { saved, enabled, visits_to_fill, reward_line, nearby_notice },
//             stats: { members, visits, cards_filled, rewards_given },
//             card_url, powered_by }
//   404 not_available (Rewards is off for all of Mesita) | not_found

import "jsr:@supabase/functions-js/edge-runtime.d.ts";
import { failWithRequestId, json, readJson, serveJson } from "../_shared/core/http.ts";
import { capabilityOn, capabilityRefusal } from "../_shared/core/capabilities.ts";
import { requireBusinessRequest } from "../_shared/core/request.ts";
import { requirePlaceAccess } from "../_shared/business/place-access.ts";
import { isUuid } from "../_shared/places/place-id.ts";
import { readBusinessRewards, readRewardPlace } from "../_shared/rewards/rewards.ts";

serveJson("business-rewards-get", async (req) => {
  const ctx = await requireBusinessRequest(req);
  if (ctx instanceof Response) return ctx;
  const { admin, user } = ctx;
  const off = await capabilityRefusal(admin, "rewards");
  if (off) return off;

  const bodyRes = await readJson<Record<string, unknown>>(req);
  if (!bodyRes.ok) return bodyRes.response;
  const placeId = bodyRes.body.place_id;
  if (!isUuid(placeId)) return json({ ok: false, error: "place_id must be a Mesita place id" }, 400);
  const access = await requirePlaceAccess(admin, user, placeId);
  if (access instanceof Response) return access;

  try {
    const place = await readRewardPlace(admin, placeId);
    if (!place) return json({ ok: false, code: "not_found", error: "Place not found" }, 404);
    return json({ ok: true, ...(await readBusinessRewards(admin, place, await capabilityOn(admin, "premier"))) });
  } catch (err) {
    return failWithRequestId("business-rewards-get", "Couldn't load Rewards. Try again.", err);
  }
});
