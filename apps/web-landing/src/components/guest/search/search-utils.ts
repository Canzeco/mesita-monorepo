// Small pure helpers for Search (imported from the old guest web's
// search-utils.ts, f89818baa^; MESITA-6438): the sight and the clear window's
// geometry, the rail's paging, and distances for the cards. The Google
// session tokens, prediction matching and bar-pick anchor went with the typed
// Google search: the web's bar filters the loaded places (name-filter.ts).

import type { Place } from "@/lib/api/places";
import { haversineKm } from "@/lib/utils";

import type { MapBounds } from "./catalog-api";
import { getSightFrame } from "./sight-frame";

/** Where the map's sight sits, a share of the map's height from its top: the
 *  middle of the measured clear window (sight-frame.ts), 0.38 before the
 *  first measure. The crosshair draws here, every viewport load is centred
 *  here, and a camera centre puts its target here. */
export function sightY(): number {
  const f = getSightFrame();
  return (f.top + f.bottom) / 2;
}

/** The sight's share of the map's width from its left: the middle of what
 *  the floating panels leave (MESITA-6504); 0.5 with none. */
export function sightX(): number {
  const f = getSightFrame();
  return (f.left + f.right) / 2;
}

const mercatorY = (lat: number) =>
  Math.log(Math.tan(Math.PI / 4 + (lat * Math.PI) / 360));
const latOfMercatorY = (y: number) =>
  ((2 * Math.atan(Math.exp(y)) - Math.PI / 2) * 180) / Math.PI;

/** The box a map of `width`×`height` px shows centred on `target` at web
 *  Mercator zoom `zoom` (256px tiles): the cities shortcut loads the view it
 *  is about to show (MESITA-6518). */
export function boxAtZoom(
  target: { lat: number; lng: number },
  zoom: number,
  width: number,
  height: number,
): Box {
  const world = 256 * 2 ** zoom;
  const halfLng = (180 * width) / world;
  const halfY = (Math.PI * height) / world;
  const y = mercatorY(target.lat);
  return {
    south: latOfMercatorY(y - halfY),
    north: latOfMercatorY(y + halfY),
    west: target.lng - halfLng,
    east: target.lng + halfLng,
  };
}

/** The point under the sight: sightY() down the view, Mercator-exact. */
export function viewportSight(box: {
  south: number;
  west: number;
  north: number;
  east: number;
}): { lat: number; lng: number } {
  // Longitude is linear across the screen; a dateline box keeps its centre.
  const lng =
    box.west <= box.east
      ? box.west + (box.east - box.west) * sightX()
      : viewportCenter(box).lng;
  const north = mercatorY(box.north);
  const south = mercatorY(box.south);
  return { lat: latOfMercatorY(north - (north - south) * sightY()), lng };
}

/** The camera centre that puts `target` under the sight, for a view `scale`
 *  times as tall as `box` (a zoom change halves or doubles it). */
export function centerForSight(
  box: { south: number; north: number; west?: number; east?: number },
  target: { lat: number; lng: number },
  scale = 1,
): { lat: number; lng: number } {
  const span = (mercatorY(box.north) - mercatorY(box.south)) * scale;
  const lngSpan =
    box.west != null && box.east != null && box.west < box.east
      ? (box.east - box.west) * scale
      : 0;
  return {
    lat: latOfMercatorY(mercatorY(target.lat) - span * (0.5 - sightY())),
    lng: target.lng + lngSpan * (0.5 - sightX()),
  };
}

type Box = { south: number; west: number; north: number; east: number };

/** The clear window's box (MESITA-3020): `box` less the strips the header
 *  and the card rail cover, Mercator-exact. */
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
export function viewportCenter(box: {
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

/** Which rail page is centered, given the page width in px
 *  (railPageWidth: the carousel less RAIL_PAGE_INSET_PX). */
export function railCenterIndex(
  scrollLeft: number,
  pageWidth: number,
  count: number,
): number {
  if (count <= 0 || pageWidth <= 0) return 0;
  return Math.max(0, Math.min(Math.round(scrollLeft / pageWidth), count - 1));
}

/**
 * Centre the rail card for the selected place?
 *
 * A flick that already parked on the card must NOT be re-centred —
 * scrollIntoView would fight the finger, so the pager naming the card
 * (`idx === railIndex`) normally means "leave it alone". A TAP overrides
 * that (Pato, 2026-08-29): opening a collapsed rail leaves railIndex
 * stale at 0, so card 0 looked already-centred and the tap scrolled
 * nothing. The guest tapped a pin and the carousel did not move.
 */
export function shouldCenterRailCard(
  idx: number,
  railIndex: number,
  tapped: boolean,
): boolean {
  if (idx < 0) return false;
  if (tapped) return true;
  return idx !== railIndex;
}

/** First catalog card is selected until a pin or a scroll picks another.
 *  A stale id (an auto-reload replaced the set) falls back to the first card. */
export function defaultRailSelection(
  ids: readonly string[],
  current: string | null,
): string | null {
  if (ids.length === 0) return null;
  if (current && ids.includes(current)) return current;
  return ids[0] ?? null;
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
