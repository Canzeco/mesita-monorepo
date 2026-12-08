import { useEffect, useMemo, useState, useSyncExternalStore } from "react";
import { AccessibilityInfo } from "react-native";

import { computeOpenState } from "@/generated/shared/place-to-detail-helpers";
import type { PlaceDetail } from "@/generated/shared/place-detail";

// THE WEB'S ten-minute-clock.ts, MIRRORED (MESITA-6357): sync-shared copies
// only modules without a package import, and that one imports react. Same
// rule, same numbers: one clock in ten-minute steps for the whole app, so the
// place screen's open/closed and Reserve's times move on their own.

export const TEN_MIN = 600_000;

function subscribeTenMin(listener: () => void) {
  const id = setInterval(listener, TEN_MIN);
  return () => clearInterval(id);
}

/** Now in ten-minute steps. */
export function useTenMinuteClock(): number {
  return useSyncExternalStore(subscribeTenMin, () => Math.floor(Date.now() / TEN_MIN));
}

/** Open or closed by the place's own hours on the phone's clock, read again
 *  every ten minutes; the server's answer when the hours cannot say. */
export function useLiveOpenState(place: Pick<PlaceDetail, "hours" | "timezone" | "open_now" | "opens_at" | "closes_at">): {
  open_now: boolean | null;
  opens_at: string;
  closes_at: string;
} {
  const clock = useTenMinuteClock();
  const { hours, timezone, open_now, opens_at, closes_at } = place;
  return useMemo(() => {
    void clock;
    const fallback = { open_now, opens_at, closes_at };
    if (hours == null) return fallback;
    const live = computeOpenState(hours, timezone);
    return live.open_now === null ? fallback : live;
  }, [clock, hours, timezone, open_now, opens_at, closes_at]);
}

/** The phone's Reduce Motion and screen reader, kept current (the web's
 *  prefers-reduced-motion). A moving box holds still under either. */
export function useMotionPrefs(): { reduce: boolean; reader: boolean } {
  const [prefs, setPrefs] = useState({ reduce: false, reader: false });
  useEffect(() => {
    let live = true;
    void Promise.all([AccessibilityInfo.isReduceMotionEnabled(), AccessibilityInfo.isScreenReaderEnabled()]).then(([reduce, reader]) => {
      if (live) setPrefs({ reduce, reader });
    });
    const a = AccessibilityInfo.addEventListener("reduceMotionChanged", (reduce) => setPrefs((p) => ({ ...p, reduce })));
    const b = AccessibilityInfo.addEventListener("screenReaderChanged", (reader) => setPrefs((p) => ({ ...p, reader })));
    return () => {
      live = false;
      a.remove();
      b.remove();
    };
  }, []);
  return prefs;
}
