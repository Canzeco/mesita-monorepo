"use client";

import { useMemo, useSyncExternalStore } from "react";

import type { PlaceDetail } from "../../place-detail";
import { computeOpenState } from "../../place-to-detail-helpers";

/** The clock the Reserve box and the open line read, in ten-minute steps: the
 *  server render and the first client render read null, so they match; the
 *  value moves on as the hour passes. */
export const TEN_MIN = 600_000;
function subscribeTenMin(listener: () => void) {
  const id = setInterval(listener, TEN_MIN);
  return () => clearInterval(id);
}
export function useTenMinuteClock(): number | null {
  return useSyncExternalStore(subscribeTenMin, () => Math.floor(Date.now() / TEN_MIN), () => null);
}

type OpenLine = Pick<PlaceDetail, "open_now" | "opens_at" | "closes_at">;

/** The place's open line, live (MESITA-6167): recomputed from the raw hours
 *  and the place's timezone every ten minutes once the page runs, so a place
 *  that closes while the screen is open stops saying Open. Until then, and
 *  for a place with no raw hours, the line the adapter fixed at load. */
export function useLiveOpenState(place: PlaceDetail): OpenLine {
  const clock = useTenMinuteClock();
  const { hours, timezone, open_now, opens_at, closes_at } = place;
  return useMemo(() => {
    if (clock === null || hours == null) return { open_now, opens_at, closes_at };
    const live = computeOpenState(hours, timezone);
    return live.open_now === null ? { open_now, opens_at, closes_at } : live;
  }, [clock, hours, timezone, open_now, opens_at, closes_at]);
}
