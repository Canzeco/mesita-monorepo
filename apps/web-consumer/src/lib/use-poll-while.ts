"use client";

import { useEffect } from "react";

export { isAwaitingPlace } from "@/lib/reservation-status";

/** Every 10 s while a reservation on screen is still waiting for the place. */
export const BOOKING_POLL_MS = 10_000;

/**
 * Calls `tick` every `ms` while `active`, and stops the moment it is not
 * (MESITA-3619: a reservation page refreshes while Pending or Calling). The state change
 * happens in the interval's callback, never in the effect body, so it passes
 * Next 16's set-state-in-effect rule. A hidden tab skips its ticks.
 */
export function usePollWhile(active: boolean, tick: () => void, ms: number = BOOKING_POLL_MS) {
  useEffect(() => {
    if (!active) return;
    const id = window.setInterval(() => {
      if (document.visibilityState === "visible") tick();
    }, ms);
    return () => window.clearInterval(id);
  }, [active, tick, ms]);
}
