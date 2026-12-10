"use client";

// The live bids of one place, read again and again (MESITA-6544): the menu's
// "N live" badge every 30 s, the open Bids page every 5 s. Only the light
// read (business-bid-list scope "live": the live bids and the credit room,
// no stats, no history), through the server action, never efInvoke here.
// Only while it is asked (the `bids` flag on, a place chosen) and the tab is
// visible; a hidden tab reads nothing and reads once as it comes back. A
// tick is skipped while a read is still out, and none runs while `paused`
// (an Accept is being submitted). 404 not_available (the flag went off)
// stops it and hides the badge; any other failure keeps the last answer and
// marks it stale.

import { useCallback, useEffect, useRef, useState } from "react";
import { getLiveBids, type PlaceBidsLive } from "@/lib/business-api";

export type LiveBids = {
  data: PlaceBidsLive | null;
  /** When `data` was read (the browser's clock), for the countdowns. */
  readAt: number;
  /** The last read failed: `data` is older than it looks. */
  stale: boolean;
  /** The server said Bids are not available: no badge, no more reads. */
  off: boolean;
  /** Read now (after an Accept). */
  refresh: () => Promise<void>;
};

export function useLiveBids({
  placeId,
  enabled,
  intervalMs,
  paused = false,
  initial = null,
}: {
  placeId: string | null;
  enabled: boolean;
  intervalMs: number;
  paused?: boolean;
  initial?: { data: PlaceBidsLive; readAt: number } | null;
}): LiveBids {
  const [state, setState] = useState<{ key: string | null; data: PlaceBidsLive | null; readAt: number; stale: boolean; off: boolean }>(() => ({
    key: placeId,
    data: initial?.data ?? null,
    readAt: initial?.readAt ?? 0,
    stale: false,
    off: false,
  }));
  const inFlight = useRef(false);
  const hadInitial = useRef(initial !== null);
  const pausedRef = useRef(paused);
  useEffect(() => {
    pausedRef.current = paused;
  }, [paused]);

  const read = useCallback(async () => {
    if (!placeId || inFlight.current) return;
    inFlight.current = true;
    try {
      const r = await getLiveBids(placeId);
      if (r.ok) setState({ key: placeId, data: r.data, readAt: Date.now(), stale: false, off: false });
      else if (r.code === "not_available") setState({ key: placeId, data: null, readAt: Date.now(), stale: false, off: true });
      else setState((s) => ({ ...s, stale: true }));
    } catch {
      setState((s) => ({ ...s, stale: true }));
    } finally {
      inFlight.current = false;
    }
  }, [placeId]);

  const off = state.key === placeId && state.off;
  useEffect(() => {
    if (!enabled || !placeId || off) return;
    let timer: number | null = null;
    const tick = () => {
      if (document.visibilityState === "visible" && !pausedRef.current) void read();
    };
    const start = () => {
      if (timer === null) timer = window.setInterval(tick, intervalMs);
    };
    const stop = () => {
      if (timer !== null) window.clearInterval(timer);
      timer = null;
    };
    const onVisible = () => {
      if (document.visibilityState === "visible") {
        tick();
        start();
      } else stop();
    };
    // The first read waits one tick when the page brought its own answer.
    if (!hadInitial.current) window.setTimeout(tick, 0);
    hadInitial.current = false;
    if (document.visibilityState === "visible") start();
    document.addEventListener("visibilitychange", onVisible);
    return () => {
      stop();
      document.removeEventListener("visibilitychange", onVisible);
    };
  }, [enabled, placeId, intervalMs, off, read]);

  const mine = state.key === placeId;
  return {
    data: mine ? state.data : null,
    readAt: mine ? state.readAt : 0,
    stale: mine && state.stale,
    off,
    refresh: read,
  };
}
