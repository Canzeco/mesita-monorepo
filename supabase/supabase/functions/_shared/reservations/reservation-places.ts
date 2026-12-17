// Attaching the place summary to reservation rows.
//
// One extra query per list: callers select `place_id` on their rows and get back
// the flat `place` shape clients already speak. Every column is read from
// `places` itself; the `place_profiles` view was dropped (20261203100000), and
// an embed of it failed silently, so every row lost its place (MESITA-7085).

import type { SupabaseClient } from "jsr:@supabase/supabase-js@2";
import { rowPlaceId } from "../places/place-id.ts";
import { placeZone } from "../core/local-time.ts";

type PlaceSummary = {
  id: string;
  slug: string | null;
  name: string | null;
  category: string | null;
  photos: string[] | null;
  address: string | null;
  price_level: number | null;
  lat: number | null;
  lng: number | null;
  /** The place's IANA zone (MESITA-3626) — every slot is its wall clock. */
  timezone: string;
  /** The place's weekly hours (MESITA-3953): the Reschedule sheet offers only
   *  times inside them. Null when the place has none. */
  hours: unknown;
};

type PlaceRow = Omit<PlaceSummary, "timezone"> & { timezone: string | null };

type RowWithPlace = {
  project_id?: string | null;
  place_id?: string | null;
};

/**
 * Returns the rows with `place` populated (null when the place is missing).
 * Order and every other field are preserved. Callers may select `place_id`
 * (the live column) or leftover `project_id`; the wire field `project_id`
 * is always filled so frozen clients keep reading the same JSON key.
 */
export async function attachPlaces<T extends RowWithPlace>(
  admin: SupabaseClient,
  rows: T[],
): Promise<Array<T & { place: PlaceSummary | null; project_id: string | null }>> {
  const ids = [
    ...new Set(rows.map((r) => rowPlaceId(r)).filter((v): v is string => !!v)),
  ];
  const byId = new Map<string, PlaceSummary>();

  if (ids.length > 0) {
    const { data, error } = await admin
      .from("places")
      .select("id, slug, name, category, photos, address, price_level, lat, lng, timezone, hours")
      .in("id", ids);
    // Logged, never thrown: a booking already written must still answer.
    if (error) console.error(`[reservation-places] places: ${error.message}`);
    for (const p of (data ?? []) as PlaceRow[]) {
      byId.set(p.id, {
        ...p,
        // `name` is Google's name, copied from google_name (MESITA-6669).
        name: p.name === "(unnamed)" ? null : p.name,
        timezone: placeZone(p),
      });
    }
  }

  return rows.map((r) => {
    const id = rowPlaceId(r);
    return {
      ...r,
      project_id: id,
      place: (id ? byId.get(id) : undefined) ?? null,
    };
  });
}
