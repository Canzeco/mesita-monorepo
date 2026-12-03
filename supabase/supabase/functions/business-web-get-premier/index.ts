// Supabase Edge Function — business-web-get-premier
//
// MESITA-3103; read-only since MESITA-5423 (a place never buys a plan). The
// place's Premier as its Business page shows it, for whoever runs the place
// or a super-admin: the level guests see now (places.boost_tier), the running
// and queued Upgrade days (place_manual_premier: bought by a guest, or given
// by Mesita) and the ad counts (premier_ad_counts). Nothing here buys,
// changes or stops anything.
//
// Body: { place_id: uuid }
// Response: { ok, role, level: 0|1|2,
//             upgrades: [{ tier, starts_at, ends_at, origin: guest|mesita }],
//             ads: { impressions, taps } }

import "jsr:@supabase/functions-js/edge-runtime.d.ts";
import { json, readJson, serveJson } from "../_shared/core/http.ts";
import { requireBusinessRequest } from "../_shared/core/request.ts";
import { isUuid } from "../_shared/places/place-id.ts";
import { requirePlaceAccess } from "../_shared/business/place-access.ts";
import { readPlacePremier } from "../_shared/premier/place-premier-read.ts";

serveJson("business-web-get-premier", async (req) => {
  const ctx = await requireBusinessRequest(req);
  if (ctx instanceof Response) return ctx;
  const { admin, user } = ctx;

  const bodyRes = await readJson<Record<string, unknown>>(req);
  if (!bodyRes.ok) return bodyRes.response;
  const placeId = bodyRes.body.place_id;
  if (!isUuid(placeId)) return json({ ok: false, error: "place_id must be a Mesita place id" }, 400);

  const access = await requirePlaceAccess(admin, user, placeId);
  if (access instanceof Response) return access;

  return await readPlacePremier(admin, placeId, access.role);
});
