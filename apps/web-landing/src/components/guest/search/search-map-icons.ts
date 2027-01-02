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

/** THE ROOM RULE (MESITA-8176): a place is its photo wherever the photo has
 *  room at this zoom, the better ranked place first, so a whole city opens on
 *  photos and never on a pile. A place without room is a dot until the
 *  visitor zooms in. Premier always keeps its photo; the tapped place gets
 *  one too, over the rest. */
export function pickPhotoPins(
  pins: {
    id: string;
    lat: number;
    lng: number;
    premier: boolean;
    hasPhoto: boolean;
  }[],
  zoom: number,
  heldId: string | null,
): Set<string> {
  const world = 256 * 2 ** zoom;
  const placed: { x: number; y: number }[] = [];
  const photos = new Set<string>();
  for (const pin of [
    ...pins.filter((p) => p.premier),
    ...pins.filter((p) => !p.premier && p.hasPhoto),
  ]) {
    // Web Mercator, the map's own projection.
    const sin = Math.sin((pin.lat * Math.PI) / 180);
    const x = ((pin.lng + 180) / 360) * world;
    const y =
      (0.5 - Math.log((1 + sin) / (1 - sin)) / (4 * Math.PI)) * world;
    const room = placed.every(
      (p) => Math.hypot(p.x - x, p.y - y) >= PHOTO_ROOM,
    );
    if (!pin.premier && !room) {
      if (pin.id === heldId) photos.add(pin.id);
      continue;
    }
    placed.push({ x, y });
    if (pin.hasPhoto) photos.add(pin.id);
  }
  return photos;
}

/** Between two photos' centres: a photo's 48px and a little air. */
const PHOTO_ROOM = 52;

/** A place's photo in a white ring, Premier's size. */
const PHOTO_PIN: MapPinLook = {
  ...MAP_PREMIER_PIN,
  stroke: MAP_NORMAL_PIN.stroke,
};

/** `photo`: this pin is drawn as its photo now (the room rule). */
function pinLook(
  { premier, partner }: PlaceKind,
  photo: boolean,
): MapPinLook {
  if (premier) return MAP_PREMIER_PIN;
  if (photo) return PHOTO_PIN;
  return partner ? MAP_PARTNER_PIN : MAP_NORMAL_PIN;
}

/** `held` is the tapped pin: the same colour, larger (MESITA-7136). */
export function placeIcon(kind: PlaceKind, photo: boolean, held: boolean) {
  const look = pinLook(kind, photo);
  return sized(
    mapPinIcon(
      held ? { ...look, radius: look.radius + MAP_HELD_GROWTH } : look,
    ),
    look.size,
  );
}

/** How far right of a pin's centre its name starts: clear of the ink outline
 *  the tapped one wears. */
export function labelClearance(kind: PlaceKind, photo: boolean): number {
  const look = pinLook(kind, photo);
  return look.radius + look.strokeWeight / 2 + 6;
}

/** The dot (MESITA-3980): gold for Premier, else ink, ringed white so it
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
 * dot, over Premier, over Partners, over Normal pins, over dots; within a
 * kind, the better ranked place over the next. Every marker is drawn
 * unoptimized so Maps honours one z order across all of them (an optimized
 * marker sits on its own canvas layer, outside the order).
 */
export const Z = {
  dot: 1,
  premierDot: 2,
  normal: 1000,
  partner: 2000,
  premier: 3000,
  you: 5000,
  selected: 6000,
} as const;

/** `rank` is the place's row in the list, 0 the best. A pin takes two steps,
 *  its disc and its photo one over it (SearchMapFaces). */
export function pinZ(
  { premier, partner }: PlaceKind,
  held: boolean,
  rank: number,
): number {
  if (held) return Z.selected;
  const band = premier ? Z.premier : partner ? Z.partner : Z.normal;
  return band + 2 * (499 - Math.min(rank, 499));
}

export function userIcon() {
  return sized(mapPinIcon(MAP_YOU_PIN), MAP_YOU_PIN.size);
}
