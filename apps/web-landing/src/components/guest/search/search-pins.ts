// FOUR KINDS OF PLACE (Pato, 2026-12-30, MESITA-8156: "Normal, Premier,
// Partners, Premier + Partners"), two separate facts:
//
//   Premier   paid to be shown higher (`boost_tier` 1 or 2)
//   Partner   accepts prepayments, so its credit can be added to a Wallet
//
// On the map a place is its round photo, in a white ring or, Premier, a pink
// one, and a Partner carries its bonus in green under it (search-map-icons.ts,
// SearchMapFaces.tsx). In the list and on the map's card the same two facts
// are tags (home/place-tags.tsx).

import { isPremierPlace } from "@mesita/place-profile";
import type { Place } from "@/lib/api/places";
import { isGoogleOnlyPlace } from "@/lib/place-placeholder";
import type { Capabilities } from "@/lib/capabilities";
import { cardOfferBoxes } from "../home/offer-button";

export type PlaceKind = {
  premier: boolean;
  partner: boolean;
  /** A Partner's best bonus on sale now, in whole percent, the server's own
   *  number (cardBonuses); 0 for a place that is no Partner. */
  pct: number;
};

/** THE QUICK FILTER (MESITA-8168, Pato 2026-12-30: "es all, Premiere y
 *  Partners, se entiende perfectamente"). A place that is both answers to
 *  either. The server also knows `other`, which nothing here asks for. */
export type KindFilter = "all" | "premier" | "partner";

export function kindMatches(filter: KindFilter, kind: PlaceKind): boolean {
  if (filter === "all") return true;
  return kind[filter];
}

/** What a place is. A hidden product (Admin console › Capabilities,
 *  MESITA-7700) marks nobody: Premier off, no Premier; Payments off, no
 *  Partner. */
export function placeKind(
  place: Place,
  caps: Pick<Capabilities, "premier" | "payments">,
): PlaceKind {
  const pct =
    caps.payments && !isGoogleOnlyPlace(place)
      ? (cardOfferBoxes(place)[0]?.pct ?? 0)
      : 0;
  return {
    premier: caps.premier && isPremierPlace(place),
    partner: pct > 0,
    pct,
  };
}

/** ONLY MESITA PLACES ON THE MAP (Pato, MESITA-2941): the Area pool may
 *  still carry a Google-only stub (`g:` id); the phone drops it, and so do we. */
export function catalogPlaceOnMesita(place: {
  id: string;
  googleOnly?: boolean;
  from_google?: boolean;
}): boolean {
  if (!place.googleOnly && !place.from_google) return true;
  return !place.id.startsWith("g:");
}

/** Has the place a point on the map, so a pin and a card? */
export function isLocated(
  place: Place,
): place is Place & { lat: number; lng: number } {
  return typeof place.lat === "number" && typeof place.lng === "number";
}
