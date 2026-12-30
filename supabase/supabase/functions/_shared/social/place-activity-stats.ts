// Profile Stats (MESITA-2735): a place's Views, opens and likes.
// VIEWS ARE NOT OPENS (Pato, MESITA-8117: "views general, no a las opens"):
// `views` is the card seen on a screen (place_impressions, the number Business
// calls Views), the one customers read. `viewed` is every open (MESITA-3422,
// place_view_counts), kept for Admin and for phones that shipped with it. Likes
// are place_like_counts, one per Public member, everywhere: a total that moved
// for a Private member's like would tell its minute, and one above the Social
// tab's would tell of a minor's (MESITA-8173).

import type { SupabaseClient } from "jsr:@supabase/supabase-js@2";

type PlaceProfileStats = {
  viewed: number;
  saved: number;
};

/** Every time the place's card was on a screen. Null when the read failed:
 *  customers see no number rather than a false 0. */
async function countSeen(admin: SupabaseClient, placeId: string): Promise<number | null> {
  const { data, error } = await admin.rpc("place_impressions_sources", { p_place_id: placeId });
  if (error) {
    console.error("[place-activity-stats] seen:", error.message);
    return null;
  }
  return ((data ?? []) as { impressions: number | string }[])
    .reduce((sum, r) => sum + (Number(r.impressions) || 0), 0);
}

async function countSaved(admin: SupabaseClient, placeId: string): Promise<number> {
  const { data, error } = await admin.from("place_like_counts").select("likes").eq("place_id", placeId).maybeSingle();
  if (error) {
    console.error("[place-activity-stats] saved:", error.message);
    return 0;
  }
  // No row = no likes.
  return Number((data as { likes: number } | null)?.likes) || 0;
}

/** Every open per place (place_view_counts). Null when the read failed. */
async function viewCounts(
  admin: SupabaseClient,
  placeIds: readonly string[],
): Promise<Map<string, number> | null> {
  const { data, error } = await admin.rpc("place_view_counts", { p_place_ids: placeIds });
  if (error) {
    console.error("[place-activity-stats] views:", error.message);
    return null;
  }
  const out = new Map<string, number>();
  for (const r of (data ?? []) as { place_id: string; views: number | string }[]) {
    out.set(r.place_id, Number(r.views) || 0);
  }
  return out;
}

/** Best-effort counts for one place. A failed open or like read is 0; a failed
 *  views read is null. */
export async function fetchPlaceProfileStats(
  admin: SupabaseClient,
  placeId: string,
): Promise<PlaceProfileStats & { views: number | null }> {
  const [views, opens, saved] = await Promise.all([
    countSeen(admin, placeId),
    viewCounts(admin, [placeId]),
    countSaved(admin, placeId),
  ]);
  return { views, viewed: opens?.get(placeId) ?? 0, saved };
}

/** Views and likes for many places at once — the Single Place table
 *  (MESITA-2809). Views from place_view_counts (every open, MESITA-3422);
 *  likes from the stored totals in place_like_counts (no row = no likes).
 *  Best-effort: a failed read leaves the place out,
 *  and the table says "?" for it rather than a false 0. */
export async function fetchPlaceProfileStatsMany(
  admin: SupabaseClient,
  placeIds: readonly string[],
): Promise<Map<string, PlaceProfileStats>> {
  const out = new Map<string, PlaceProfileStats>();
  for (let i = 0; i < placeIds.length; i += 100) {
    const chunk = placeIds.slice(i, i + 100);
    const counts = new Map<string, PlaceProfileStats>(
      chunk.map((id) => [id, { viewed: 0, saved: 0 }]),
    );
    const views = await viewCounts(admin, chunk);
    let ok = views != null;
    for (const [id, n] of views ?? []) {
      const c = counts.get(id);
      if (c) c.viewed = n;
    }
    if (ok) {
      const { data, error } = await admin
        .from("place_like_counts")
        .select("place_id, likes")
        .in("place_id", chunk);
      if (error) {
        console.error("[place-activity-stats] many:", error.message);
        ok = false;
      } else {
        for (const r of (data ?? []) as { place_id: string; likes: number }[]) {
          const c = counts.get(r.place_id);
          if (c) c.saved = Number(r.likes) || 0;
        }
      }
    }
    if (ok) for (const [id, c] of counts) out.set(id, c);
  }
  return out;
}
