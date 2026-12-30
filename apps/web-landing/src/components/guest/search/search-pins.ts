// FOUR KINDS OF PLACE (Pato, 2026-12-30, MESITA-8156: "Normal, Premier,
// Partners, Premier + Partners"), two separate facts:
//
//   Premier   paid to be shown higher (`boost_tier` 1 or 2)
//   Partner   accepts prepayments, so its credit can be added to a Wallet
//
// On the map a Normal place is a small ink dot, a Partner a green dot, a
// Premier place its own photo in a pink ring, and a place that is both that
// photo with a green dot (search-map-icons.ts, SearchMapFaces.tsx). In the
// list the same two facts are words (SearchListRow.tsx).

import { isPremierPlace } from "@mesita/place-profile";
import type { Place } from "@/lib/api/places";
import { isGoogleOnlyPlace } from "@/lib/place-placeholder";
import type { Capabilities } from "@/lib/capabilities";
import { cardOfferBoxes } from "../home/offer-button";

export type PlaceKind = { premier: boolean; partner: boolean };

/** THE QUICK FILTER (MESITA-8161, Pato: "un filtrador rápido de quién es
 *  premier, quién es partner y como todos los demás"). A place that is both
 *  answers to either; `other` is neither. */
export type KindFilter = "all" | "premier" | "partner" | "other";

export function kindMatches(filter: KindFilter, kind: PlaceKind): boolean {
  if (filter === "all") return true;
  if (filter === "other") return !kind.premier && !kind.partner;
  return kind[filter];
}

/** What a place is. A hidden product (Admin console › Capabilities,
 *  MESITA-7700) marks nobody: Premier off, no Premier; Payments off, no
 *  Partner. */
export function placeKind(
  place: Place,
  caps: Pick<Capabilities, "premier" | "payments">,
): PlaceKind {
  return {
    premier: caps.premier && isPremierPlace(place),
    partner:
      caps.payments &&
      !isGoogleOnlyPlace(place) &&
      cardOfferBoxes(place).length > 0,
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

type PinGesture = "select" | "fly" | "open";

/**
 * THREE TAPS ON A PIN (Pato, MESITA-2488): the first selects (the pin
 * grows), the second flies the camera there (an animated pan that sets the
 * place under the sight, zoom untouched), the third opens it. A second tap
 * that finds the place already under the sight opens at once. Counted taps,
 * never a timed dblclick.
 */
export function pinGesture(
  selectedId: string | null,
  pinId: string,
  stage: { arrivedId: string | null; atSight: boolean },
): PinGesture {
  if (selectedId !== pinId) return "select";
  if (stage.arrivedId === pinId || stage.atSight) return "open";
  return "fly";
}
