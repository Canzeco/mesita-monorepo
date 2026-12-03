// Attaching the place summary to reservation rows.
//
// WHY THIS EXISTS: a PostgREST embed `place:place_profiles(...)` from
// `reservation_tickets` is IMPOSSIBLE — the FK chain is two hops,
//
//   reservation_tickets.place_id → places.id → place_profiles.id  (places_place_fk)
//
// (The table was `reservations` and the column `project_id` when this was
// written; both were renamed and the comment was not — MESITA-1718.)
//
// so the embed fails at runtime with "Could not find a relationship between
// 'reservation_tickets' and 'place_profiles' in the schema cache" (hit live
// 2026-07-27 the moment the consumer Reservations tab was ungated — the error
// named `reservations` then; the table is `reservation_tickets` now). `slug`
// isn't on `place_profiles` either — it lives on `places`. Both facts make the
// one-query embed a trap; this helper does the explicit lookup instead, exactly
// like the call engine (supabase-edgefunc-place-reservation-call) already does for a
// single row.
//
// One extra query per list: the place entity embedded with its profile — that
// direction DOES have a usable FK. Callers select `place_id` on their rows and get
// back the same flat `place` shape clients already speak.
//
// Note which side each column lives on, because the old embeds got that
// wrong as well:
//   place_profiles   → name, category, photos, address, price_level, lat, lng,
//                      timezone, hours
//   places → slug

import type { SupabaseClient } from "jsr:@supabase/supabase-js@2";
import { rowPlaceId } from "../places/place-id.ts";
import { placeZone } from "../core/local-time.ts";

export type PlaceSummary = {
  id: string;
  /** From places. */
  slug: string | null;
  /** From place_profiles. */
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
    // places.id → place_profiles.id is a real FK, so THIS embed resolves. slug comes
    // from places; the rest from place_profiles.
    const { data } = await admin
      .from("places")
      .select(
        "id, slug, place:place_profiles(id, name, google_name, category, photos, address, price_level, lat, lng, timezone, hours)",
      )
      .in("id", ids);
    type Row = {
      id: string;
      slug: string | null;
      place:
        | {
          id: string;
          name: string | null;
          google_name: string | null;
          category: string | null;
          photos: string[] | null;
          address: string | null;
          price_level: number | null;
          lat: number | null;
          lng: number | null;
          timezone: string | null;
          hours: unknown;
        }
        | null;
    };
    for (const p of (data ?? []) as unknown as Row[]) {
      // `name` is the Mesita name (MESITA-2828); google_name is Google's label.
      const placeName = p.place?.name ?? null;
      byId.set(p.id, {
        id: p.id,
        slug: p.slug ?? null,
        name: placeName === "(unnamed)" ? null : placeName,
        category: p.place?.category ?? null,
        photos: p.place?.photos ?? null,
        address: p.place?.address ?? null,
        price_level: p.place?.price_level ?? null,
        lat: p.place?.lat ?? null,
        lng: p.place?.lng ?? null,
        timezone: placeZone(p.place),
        hours: p.place?.hours ?? null,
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
