// THE PIN ICONS AND THE STACK (split from SearchMap.tsx, MESITA-7057).

import {
  MAP_PIN_HIT_SIZE,
  MAP_PIN_STROKE_COLOR,
  MAP_USER_LOCATION_STROKE_COLOR,
  MAP_USER_LOCATION_PIN_COLOR,
  MAP_DOT_RADIUS,
  MAP_DOT_SIZE,
  mapDotIcon,
  mapPinIcon,
} from "@/lib/map-defaults";
import {
  pinFillColor,
  pinToneColor,
  pinStrokeColor,
  pinStrokeWeight,
  type PinTone,
} from "./search-pins";

type MapsCtor = {
  Size: new (w: number, h: number) => { width: number; height: number };
  Point: new (x: number, y: number) => { x: number; y: number };
};

function mapsPinIcon(
  fillColor: string,
  strokeColor: string,
  strokeWeight?: number,
  radius?: number,
) {
  const raw = mapPinIcon(fillColor, strokeColor, strokeWeight, radius);
  const maps = (globalThis as { google?: { maps?: Partial<MapsCtor> } }).google
    ?.maps;
  // THE NAMESPACE COMES BEFORE ITS CLASSES (MESITA-3027). The Maps loader
  // defines `google.maps` first and fills in Size and Point when the core
  // library lands, so a pin drawn in between threw "Size is not a
  // constructor" and took the whole Search screen down. Until both exist the
  // plain icon draws; the next render, once they do, sizes it.
  if (typeof maps?.Size !== "function" || typeof maps.Point !== "function") {
    return raw;
  }
  return {
    url: raw.url,
    scaledSize: new maps.Size(MAP_PIN_HIT_SIZE, MAP_PIN_HIT_SIZE),
    anchor: new maps.Point(MAP_PIN_HIT_SIZE / 2, MAP_PIN_HIT_SIZE / 2),
  };
}

/** `held` is the tapped pin (purple). Premier is amber (MESITA-5154, MESITA-5156, MESITA-5261). Every disk is the
 *  same size (MESITA-5001, Pato: the amber dot matches black, purple, blue). */
export function placeIcon(tone: PinTone, held: boolean) {
  return mapsPinIcon(
    pinFillColor(tone, held),
    pinStrokeColor(held),
    pinStrokeWeight(held),
  );
}

/** The dot (MESITA-3980): the pin's own colour — black, or amber for
 *  Premier (MESITA-3992) — ringed white so it reads on the basemap. */
export function dotIcon(premier: boolean) {
  const raw = mapDotIcon(
    pinToneColor(premier ? "premier" : "mesita"),
    MAP_PIN_STROKE_COLOR,
    MAP_DOT_RADIUS,
  );
  const maps = (globalThis as { google?: { maps?: Partial<MapsCtor> } }).google
    ?.maps;
  if (typeof maps?.Size !== "function" || typeof maps.Point !== "function") {
    return raw;
  }
  return {
    url: raw.url,
    scaledSize: new maps.Size(MAP_DOT_SIZE, MAP_DOT_SIZE),
    anchor: new maps.Point(MAP_DOT_SIZE / 2, MAP_DOT_SIZE / 2),
  };
}

/**
 * THE STACK (Pato, MESITA-4014: "purple > blue > black > dots … and
 * remember red"): purple (the selected pin) over the blue you-are-here dot,
 * over red Premier pins, over black pins, over red dots, over black dots.
 * No black circle ever covers the blue or the purple. Every marker is drawn
 * unoptimized so Maps honours one z order across all of them (an optimized
 * marker sits on its own canvas layer, outside the order).
 */
export const Z = {
  dot: 1,
  premierDot: 2,
  pin: 10,
  premierPin: 11,
  you: 100,
  selected: 200,
} as const;

export function pinZ(tone: PinTone, held: boolean): number {
  if (held) return Z.selected;
  return tone === "premier" ? Z.premierPin : Z.pin;
}

export function userIcon() {
  return mapsPinIcon(
    MAP_USER_LOCATION_PIN_COLOR,
    MAP_USER_LOCATION_STROKE_COLOR,
  );
}
