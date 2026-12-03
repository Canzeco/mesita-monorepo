// business-web-get-premier's read (MESITA-5448): the place's Premier level,
// its running and queued Upgrade days and its ad counts. Read-only.

import type { SupabaseClient } from "jsr:@supabase/supabase-js@2";
import { json } from "../core/http.ts";
import { type Manual, MANUAL_COLUMNS, premierRankOf, readBoostPlace } from "./boost.ts";

/** The Business Premier page for one place; `role` is the caller's access role. */
export async function readPlacePremier(admin: SupabaseClient, placeId: string, role: string): Promise<Response> {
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
    role,
    level: premierRankOf(placeRes.place?.boost_tier ?? 0),
    upgrades,
    ads: {
      impressions: typeof row?.impressions === "number" ? row.impressions : 0,
      taps: typeof row?.taps === "number" ? row.taps : 0,
    },
  });
}
