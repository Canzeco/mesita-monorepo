import * as Location from "expo-location";

import type { Point } from "./model";

/** The active location's name when it is the phone's own place. */
export const HERE = "Current location";

const FIX_MS = 10_000;

/** The phone's place now; with no fix in ten seconds (indoors, a phone that
 *  never got one), the last it knew. Throws when there is neither. */
export async function findDevice(): Promise<Location.LocationObject> {
  const request = Location.getCurrentPositionAsync({ accuracy: Location.Accuracy.Balanced }).catch(() => null);
  // A simulator often delivers the fix just after the first wait. Keep the
  // same request; a second call starts over and misses it.
  const first = await firstOf(request, FIX_MS);
  if (first) return first;
  const last = await Location.getLastKnownPositionAsync();
  if (last) return last;
  const late = await firstOf(request, FIX_MS);
  if (late) return late;
  throw new Error("no location");
}

function firstOf<T>(pending: Promise<T | null>, ms: number): Promise<T | null> {
  let timer: ReturnType<typeof setTimeout> | undefined;
  const slow = new Promise<null>((done) => {
    timer = setTimeout(() => done(null), ms);
  });
  return Promise.race([pending, slow]).finally(() => clearTimeout(timer));
}

/** Metres between two points (haversine). */
export function metresBetween(a: Point, b: Point): number {
  const rad = Math.PI / 180;
  const dLat = (b.lat - a.lat) * rad;
  const dLng = (b.lng - a.lng) * rad;
  const h = Math.sin(dLat / 2) ** 2 + Math.cos(a.lat * rad) * Math.cos(b.lat * rad) * Math.sin(dLng / 2) ** 2;
  return 2 * 6_371_000 * Math.asin(Math.min(1, Math.sqrt(h)));
}
