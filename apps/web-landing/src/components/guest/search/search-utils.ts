// Small pure helpers for Search (imported from the old guest web's
// search-utils.ts, f89818baa^; MESITA-6438): the sight and the clear window's
// geometry, and distances for the cards. The Google
// session tokens, prediction matching and bar-pick anchor went with the typed
// Google search: the web's bar filters the loaded places (name-filter.ts).

import type { Place } from "@/lib/api/places";
import { haversineKm } from "@/lib/utils";

import type { MapBounds } from "./catalog-api";
import { getSightFrame } from "./sight-frame";

/** Where the map's sight sits, a share of the map's height from its top: the
 *  middle of the measured clear window (sight-frame.ts), 0.38 before the
 *  first measure. The crosshair draws here, every viewport load is centred
 *  here, and a camera centre puts its target here. `foot` is what a phone's
 *  card takes at the window's foot. */
function sightY(foot = 0): number {
  const f = getSightFrame();
  return (f.top + f.bottom - foot) / 2;
}

/** The sight's share of the map's width from its left: the middle of what
 *  the floating panels leave (MESITA-6504); 0.5 with none. */
function sightX(): number {
  const f = getSightFrame();
  return (f.left + f.right) / 2;
}

const mercatorY = (lat: number) =>
  Math.log(Math.tan(Math.PI / 4 + (lat * Math.PI) / 360));
const latOfMercatorY = (y: number) =>
  ((2 * Math.atan(Math.exp(y)) - Math.PI / 2) * 180) / Math.PI;

/** The point under the sight: sightY() down the view, Mercator-exact. */
export function viewportSight(
  box: {
    south: number;
    west: number;
    north: number;
    east: number;
  },
  foot = 0,
): { lat: number; lng: number } {
  // Longitude is linear across the screen; a dateline box keeps its centre.
  const lng =
    box.west <= box.east
      ? box.west + (box.east - box.west) * sightX()
      : viewportCenter(box).lng;
  const north = mercatorY(box.north);
  const south = mercatorY(box.south);
  return { lat: latOfMercatorY(north - (north - south) * sightY(foot)), lng };
}

/** The camera centre that puts `target` under the sight, for a view `scale`
 *  times as tall as `box` (a zoom change halves or doubles it). */
export function centerForSight(
  box: { south: number; north: number; west?: number; east?: number },
  target: { lat: number; lng: number },
  scale = 1,
  foot = 0,
): { lat: number; lng: number } {
  const span = (mercatorY(box.north) - mercatorY(box.south)) * scale;
  const lngSpan =
    box.west != null && box.east != null && box.west < box.east
      ? (box.east - box.west) * scale
      : 0;
  return {
    lat: latOfMercatorY(mercatorY(target.lat) - span * (0.5 - sightY(foot))),
    lng: target.lng + lngSpan * (0.5 - sightX()),
  };
}

/** The same, for a map that has no view yet: from its size and zoom. The
 *  world is 256 px wide at zoom 0 and doubles with each level. */
export function openingCenter(
  target: { lat: number; lng: number },
  zoom: number,
  width: number,
  height: number,
): { lat: number; lng: number } {
  const world = 256 * 2 ** zoom;
  const up = ((0.5 - sightY()) * height * 2 * Math.PI) / world;
  return {
    lat: latOfMercatorY(mercatorY(target.lat) - up),
    lng: target.lng + ((0.5 - sightX()) * width * 360) / world,
  };
}

type Box = { south: number; west: number; north: number; east: number };

/** The clear window's box (MESITA-3020): `box` less the strips the panel
 *  and the chips cover, Mercator-exact. */
export function clearBox(box: Box): Box {
  const f = getSightFrame();
  const north = mercatorY(box.north);
  const span = north - mercatorY(box.south);
  const width = box.west < box.east ? box.east - box.west : 0;
  return {
    ...box,
    north: latOfMercatorY(north - span * f.top),
    south: latOfMercatorY(north - span * f.bottom),
    west: box.west + width * f.left,
    east: width > 0 ? box.west + width * f.right : box.east,
  };
}

/** What a load sends as `bounds`: the clear window, not the whole canvas.
 *  The EF reads `bounds` only for the screen radius (its nearest edge from
 *  the sight), so the server's circle is the ring drawn (MESITA-3020). */
export function sightBounds(box: Box | null): MapBounds | null {
  return box ? boxBounds(clearBox(box)) : null;
}

/** The visible map as the EF's `bounds` (MESITA-2499). Null when the box
 *  crosses the dateline or is degenerate, which the EF cannot read: that
 *  load falls back to its centre inside the operator's radius. */
export function boxBounds(box: Box | null): MapBounds | null {
  if (!box) return null;
  const ok = [box.south, box.west, box.north, box.east].every(Number.isFinite);
  if (!ok || !(box.south < box.north) || !(box.west < box.east)) return null;
  return {
    low: { lat: box.south, lng: box.west },
    high: { lat: box.north, lng: box.east },
  };
}

/** The box a Location is shown in: Google's extent for it, unless the place's
 *  own point sits far off that box's middle. San Pedro Garza García's runs
 *  260 km west and 10 km east of it, half of northern Mexico (MESITA-8197).
 *  Then each side goes as far as the nearer one does, and at least 2 km. A box
 *  over the dateline stays Google's. */
export function locationBox(
  at: { lat: number; lng: number },
  { low, high }: MapBounds,
): Box {
  if (low.lng > high.lng)
    return { south: low.lat, west: low.lng, north: high.lat, east: high.lng };
  const [south, north] = halves(at.lat - low.lat, high.lat - at.lat);
  const [west, east] = halves(at.lng - low.lng, high.lng - at.lng);
  return {
    south: at.lat - south,
    north: at.lat + north,
    west: at.lng - west,
    east: at.lng + east,
  };
}

/** How many times farther one side may go than the other. */
const LOPSIDED = 6;
const NEAREST_DEG = 0.02;

function halves(before: number, after: number): [number, number] {
  const near = Math.max(Math.min(before, after), NEAREST_DEG);
  return Math.max(before, after) > near * LOPSIDED
    ? [near, near]
    : [before, after];
}

/** The search ring's share of the cross's distance to the nearest edge, so
 *  it never touches the map's border (Pato, MESITA-2825: "add border
 *  margin"). The client mirror of the EF's SCREEN_RING_INSET. */
export const RING_INSET = 0.9;

/** The view `box` becomes once `target` sits under the sight at the same
 *  zoom (MESITA-2499): a load that leaves before its camera move lands (a
 *  fix, the disc, a place pick) asks for the map the guest is about to see.
 *  Null across the dateline. */
export function boxAtSight(
  box: Box | null,
  target: { lat: number; lng: number },
): Box | null {
  if (!box || !(box.west < box.east)) return null;
  const center = centerForSight(box, target);
  const half = (mercatorY(box.north) - mercatorY(box.south)) / 2;
  const halfLng = (box.east - box.west) / 2;
  return {
    south: latOfMercatorY(mercatorY(center.lat) - half),
    north: latOfMercatorY(mercatorY(center.lat) + half),
    west: center.lng - halfLng,
    east: center.lng + halfLng,
  };
}

/**
 * Camera center of a map viewport. west > east is the dateline wrap.
 */
function viewportCenter(box: {
  south: number;
  west: number;
  north: number;
  east: number;
}): { lat: number; lng: number } {
  const lat = (box.south + box.north) / 2;
  if (box.west <= box.east) {
    return { lat, lng: (box.west + box.east) / 2 };
  }
  const span = 180 - box.west + (box.east + 180);
  let lng = box.west + span / 2;
  if (lng > 180) lng -= 360;
  return { lat, lng };
}

/**
 * Has the guest's fix left the loaded catalog behind? 200 m is a couple
 * of city blocks — enough to ignore GPS jitter, small enough that a
 * neighborhood shift is obviously "somewhere else." Read only when the
 * camera was asked to move there (first load, the location disc).
 */
const CATALOG_STALE_MIN_KM = 0.2;

export function catalogIsStale(
  lastCenter: { lat: number; lng: number } | null,
  nextCenter: { lat: number; lng: number },
  minKm = CATALOG_STALE_MIN_KM,
): boolean {
  if (!lastCenter) return false;
  return (
    haversineKm(
      lastCenter.lat,
      lastCenter.lng,
      nextCenter.lat,
      nextCenter.lng,
    ) >= minKm
  );
}

/**
 * Fill distance_km from a center (the map camera for Search, or the
 * consumer's live location). Real data only — places without coordinates
 * (or before the geolocation grant) keep distance_km null and the chip
 * simply hides.
 */
export function withDistances(
  places: Place[],
  userLocation: { lat: number; lng: number } | null,
): Place[] {
  if (!userLocation) return places;
  return places.map((place) => {
    if (typeof place.lat !== "number" || typeof place.lng !== "number") {
      return place;
    }
    const km = haversineKm(
      userLocation.lat,
      userLocation.lng,
      place.lat,
      place.lng,
    );
    return { ...place, distance_km: Math.round(km * 10) / 10 };
  });
}
