// THE PIN ICONS AND THE STACK (split from SearchMap.tsx, MESITA-7057).

import {
  MAP_DOT_RADIUS,
  MAP_DOT_SIZE,
  MAP_HELD_GROWTH,
  MAP_NORMAL_PIN,
  MAP_PARTNER_PIN,
  MAP_PREMIER_PIN,
  MAP_YOU_PIN,
  mapDotIcon,
  mapPinIcon,
  type MapPinLook,
} from "@/lib/map-defaults";
import type { PlaceKind } from "./search-pins";

type MapsCtor = {
  Size: new (w: number, h: number) => { width: number; height: number };
  Point: new (x: number, y: number) => { x: number; y: number };
};

/** An icon with Maps' own Size and Point.
 *  THE NAMESPACE COMES BEFORE ITS CLASSES (MESITA-3027). The Maps loader
 *  defines `google.maps` first and fills in Size and Point when the core
 *  library lands, so a pin drawn in between threw "Size is not a
 *  constructor" and took the whole Search screen down. Until both exist the
 *  plain icon draws; the next render, once they do, sizes it. */
function sized(raw: ReturnType<typeof mapPinIcon>, size: number) {
  const maps = (globalThis as { google?: { maps?: Partial<MapsCtor> } }).google
    ?.maps;
  if (typeof maps?.Size !== "function" || typeof maps.Point !== "function") {
    return raw;
  }
  return {
    url: raw.url,
    scaledSize: new maps.Size(size, size),
    anchor: new maps.Point(size / 2, size / 2),
  };
}

function pinLook({ premier, partner }: PlaceKind): MapPinLook {
  if (premier) return MAP_PREMIER_PIN;
  return partner ? MAP_PARTNER_PIN : MAP_NORMAL_PIN;
}

/** `held` is the tapped pin: the same colour, larger (MESITA-7136). */
export function placeIcon(kind: PlaceKind, held: boolean) {
  const look = pinLook(kind);
  return sized(
    mapPinIcon(
      held ? { ...look, radius: look.radius + MAP_HELD_GROWTH } : look,
    ),
    look.size,
  );
}

/** How far right of a pin's centre its name starts. */
export function labelClearance(kind: PlaceKind): number {
  const look = pinLook(kind);
  return look.radius + look.strokeWeight / 2 + 3;
}

/** The dot (MESITA-3980): pink for Premier, else ink, ringed white so it
 *  reads on the basemap. */
export function dotIcon(premier: boolean) {
  return sized(
    mapDotIcon(
      premier ? MAP_PREMIER_PIN.stroke : MAP_NORMAL_PIN.fill,
      MAP_NORMAL_PIN.stroke,
      MAP_DOT_RADIUS,
    ),
    MAP_DOT_SIZE,
  );
}

/**
 * THE STACK (Pato, MESITA-4014): the selected pin over the blue you-are-here
 * dot, over Premier, over Partners, over Normal pins, over dots. Every marker
 * is drawn unoptimized so Maps honours one z order across all of them (an
 * optimized marker sits on its own canvas layer, outside the order).
 */
export const Z = {
  dot: 1,
  premierDot: 2,
  normal: 10,
  partner: 11,
  premier: 12,
  you: 100,
  selected: 200,
} as const;

export function pinZ({ premier, partner }: PlaceKind, held: boolean): number {
  if (held) return Z.selected;
  if (premier) return Z.premier;
  return partner ? Z.partner : Z.normal;
}

export function userIcon() {
  return sized(mapPinIcon(MAP_YOU_PIN), MAP_YOU_PIN.size);
}
