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
import { type Manual, MANUAL_COLUMNS, premierRankOf, readBoostPlace } from "../_shared/premier/boost.ts";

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

  const now = new Date().toISOString();
  const [placeRes, daysRes, countsRes] = await Promise.all([
    readBoostPlace(admin, placeId),
    admin
      .from("place_manual_premier")
      .select(MANUAL_COLUMNS)
      .eq("place_id", placeId)
      .gt("ends_at", now)
      .order("starts_at", { ascending: true })
      .limit(50),
    admin.from("premier_ad_counts").select("impressions, taps").eq("place_id", placeId).maybeSingle(),
  ]);
  if (!placeRes.ok) return json({ ok: false, error: placeRes.error }, 500);
  if (daysRes.error) return json({ ok: false, error: `manual_read: ${daysRes.error.message}` }, 500);
  if (countsRes.error) console.error(`[business-web-get-premier] premier_ad_counts: ${countsRes.error.message}`);

  // Zero-length rows (ended while queued) are not days.
  const upgrades = ((daysRes.data ?? []) as Manual[])
    .filter((m) => m.tier > 0 && Date.parse(m.ends_at) > Date.parse(m.starts_at))
    .map((m) => ({
      tier: m.tier,
      starts_at: m.starts_at,
      ends_at: m.ends_at,
      origin: m.source === "purchase" ? "guest" : "mesita",
    }));
  const row = countsRes.data as { impressions?: number; taps?: number } | null;
  return json({
    ok: true,
    role: access.role,
    level: premierRankOf(placeRes.place?.boost_tier ?? 0),
    upgrades,
    ads: {
      impressions: typeof row?.impressions === "number" ? row.impressions : 0,
      taps: typeof row?.taps === "number" ? row.taps : 0,
    },
  });
});
