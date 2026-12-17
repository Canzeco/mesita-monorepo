// DISCOVER'S BAR ASKS GOOGLE (MESITA-7298, Pato 2026-12-17: "include all
// places, like the searchbar in consumer app … also throw directions and
// actual google places … mention if place on mesita or not, and if not, the
// same button and checkout to add it"). The phone's Search bar lane,
// consumer-places-suggest, sent past the anonymous gate the way Add a place
// sends it (invokeAddEF): places, on Mesita or not, and Locations (cities,
// neighbourhoods, addresses). The server's per-caller limit
// (google_suggests_per_caller_hour) bounds what a visitor can spend.

import type { SupabaseClient } from "@supabase/supabase-js";

import { invokeAddEF } from "./_invoke";
import { str } from "./add-place";

type MapBounds = {
  low: { lat: number; lng: number };
  high: { lat: number; lng: number };
};

export type SearchSuggestion =
  | {
      kind: "place";
      placeId: string;
      mainText: string;
      secondaryText: string | null;
      /** On Mesita already: its id and slug. */
      mesita: { id: string; slug: string } | null;
    }
  | {
      kind: "location";
      placeId: string;
      mainText: string;
      secondaryText: string | null;
      /** Google's type: locality, neighborhood, route, … */
      locationType: string | null;
    };

type RawRow = {
  placeId?: unknown;
  mainText?: unknown;
  secondaryText?: unknown;
  kind?: unknown;
  locationType?: unknown;
  mesitaId?: unknown;
  mesitaSlug?: unknown;
};

/** Every row the bar can show, leaning to the map's point. */
export async function suggestAll(
  client: SupabaseClient,
  input: string,
  sessionToken: string,
  near: { lat: number; lng: number } | null,
  mode: "fast" | "deep",
): Promise<SearchSuggestion[]> {
  const res = await invokeAddEF<{ predictions?: RawRow[] }>(
    client,
    "consumer-places-suggest",
    {
      input,
      sessionToken,
      mode,
      ...(near ? { lat: near.lat, lng: near.lng } : {}),
    },
  );
  return (res.predictions ?? []).flatMap((r): SearchSuggestion[] => {
    const placeId = str(r.placeId);
    const mainText = str(r.mainText);
    if (!placeId || !mainText) return [];
    const secondaryText = str(r.secondaryText);
    if (r.kind === "location") {
      return [
        {
          kind: "location",
          placeId,
          mainText,
          secondaryText,
          locationType: str(r.locationType),
        },
      ];
    }
    const id = str(r.mesitaId);
    return [
      {
        kind: "place",
        placeId,
        mainText,
        secondaryText,
        mesita: id ? { id, slug: str(r.mesitaSlug) ?? "" } : null,
      },
    ];
  });
}

/** A picked Location's point and, when Google has one, its extent: one
 *  Details call per pick, ending the search's billing session. */
export async function resolveLocation(
  client: SupabaseClient,
  placeId: string,
  sessionToken: string,
): Promise<{ lat: number; lng: number; viewport: MapBounds | null } | null> {
  try {
    const res = await invokeAddEF<{
      anchor?: { lat?: unknown; lng?: unknown; viewport?: unknown };
    }>(client, "consumer-places-suggest", {
      anchorPlaceId: placeId,
      sessionToken,
    });
    const a = res.anchor;
    const fin = (v: unknown): v is number =>
      typeof v === "number" && Number.isFinite(v);
    if (!a || !fin(a.lat) || !fin(a.lng)) return null;
    const v = a.viewport as {
      low?: { lat?: unknown; lng?: unknown };
      high?: { lat?: unknown; lng?: unknown };
    } | null;
    const viewport =
      v &&
      fin(v.low?.lat) &&
      fin(v.low?.lng) &&
      fin(v.high?.lat) &&
      fin(v.high?.lng)
        ? {
            low: { lat: v.low.lat, lng: v.low.lng },
            high: { lat: v.high.lat, lng: v.high.lng },
          }
        : null;
    return { lat: a.lat, lng: a.lng, viewport };
  } catch {
    return null;
  }
}
