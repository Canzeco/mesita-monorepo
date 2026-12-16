// The pin tone is the coloured point on the map (imported from the old guest
// web's search-pins.ts, f89818baa^; MESITA-6438). THE LAW (Pato, MESITA-2158,
// MESITA-2925):
//
//   red    a place that is Premier (`boost_tier` 1 or 2) or sells credits
//   black  every other place of ours
//
// THREE COLOURS ON THE MAP AND NO MORE (Pato, MESITA-7136): red, black, and
// blue for the visitor's own location. The held pin keeps its colour and
// grows. Hexes live in lib/map-defaults.ts.
//
// The web has no typed Google search (MESITA-6438: the bar filters the loaded
// places by name), so the old prediction and overlay-pin helpers are gone.

import { isPremierPlace, type OfferInput } from "@mesita/place-profile";
import {
  MAP_PLACE_PIN_COLOR,
  MAP_PLACE_PIN_RADIUS,
  MAP_RED_PIN_COLOR,
  MAP_SELECTED_PIN_RADIUS,
} from "@/lib/map-defaults";
import type { Place } from "@/lib/api/places";
import { cardOfferBoxes } from "../home/offer-button";

export type PinTone = "red" | "black";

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

const TONE_COLORS: Record<PinTone, string> = {
  red: MAP_RED_PIN_COLOR,
  black: MAP_PLACE_PIN_COLOR,
};

export function pinToneColor(tone: PinTone): string {
  return TONE_COLORS[tone];
}

/** Holding a pin (the tap, MESITA-2488) grows it; the colour stays. */
export function pinRadius(held: boolean): number {
  return held ? MAP_SELECTED_PIN_RADIUS : MAP_PLACE_PIN_RADIUS;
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

/** A catalog row's tone: red for Premier or credits on sale (the card's
 *  Discounts rule), black for every other Mesita place. */
export function placePinTone(
  place: Pick<Place, "boost_tier" | "offers" | "vouchers_on_sale">,
): PinTone {
  const offers = place.offers
    ? { ...place.offers, vouchers_on_sale: place.vouchers_on_sale }
    : null;
  return isPremierPlace(place) || cardOfferBoxes(offers as OfferInput | null).length > 0
    ? "red"
    : "black";
}
