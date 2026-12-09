// The pin tone is the coloured point on the map (imported from the old guest
// web's search-pins.ts, f89818baa^; MESITA-6438). THE LAW (Pato, MESITA-2158,
// MESITA-2925):
//
//   premier  amber  Mesita Premier — a paid tier, `boost_tier` 1..3
//   mesita   black  our own place that is not Premier
//
// FOUR COLOURS ON THE MAP AND NO MORE: amber is Premier, blue is the
// visitor's own location, purple is the held pin, black is everything else.
// The SERVER states `boost_tier` on every place; an older payload without it
// stays black. Hexes live in lib/map-defaults.ts.
//
// The web has no typed Google search (MESITA-6438: the bar filters the loaded
// places by name), so the old prediction and overlay-pin helpers are gone.

import { isPremierPlace } from "@mesita/place-profile";
import {
  MAP_PIN_STROKE_COLOR,
  MAP_PIN_STROKE_WEIGHT,
  MAP_PLACE_PIN_COLOR,
  MAP_PREMIER_PIN_COLOR,
  MAP_SELECTED_PIN_COLOR,
  MAP_SELECTED_PIN_STROKE_COLOR,
  MAP_SELECTED_PIN_STROKE_WEIGHT,
} from "@/lib/map-defaults";

/** Only `premier` (a paid tier, MESITA-2925) draws amber. */
export type PinTone = "premier" | "mesita";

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
  premier: MAP_PREMIER_PIN_COLOR,
  mesita: MAP_PLACE_PIN_COLOR,
};

export function pinToneColor(tone: PinTone): string {
  return TONE_COLORS[tone];
}

/** Holding a pin (the tap, MESITA-2488) changes the colour to purple. */
export function pinFillColor(tone: PinTone, held = false): string {
  return held ? MAP_SELECTED_PIN_COLOR : pinToneColor(tone);
}

export function pinStrokeColor(held: boolean): string {
  return held ? MAP_SELECTED_PIN_STROKE_COLOR : MAP_PIN_STROKE_COLOR;
}

/** One ring weight for every pin, held or not (MESITA-3998). */
export function pinStrokeWeight(held: boolean): number {
  return held ? MAP_SELECTED_PIN_STROKE_WEIGHT : MAP_PIN_STROKE_WEIGHT;
}

export type PinGesture = "select" | "fly" | "open";

/**
 * THREE TAPS ON A PIN (Pato, MESITA-2488): the first selects (the pin turns
 * purple), the second flies the camera there (an animated pan that sets the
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

/** A catalog row's tone: Premier amber, every other Mesita place black. */
export function placePinTone(place: { boost_tier?: number | null }): PinTone {
  return isPremierPlace(place) ? "premier" : "mesita";
}
