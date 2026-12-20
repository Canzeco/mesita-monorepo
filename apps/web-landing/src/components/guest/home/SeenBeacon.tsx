"use client";

import { useEffect, useRef } from "react";
import { noteSeen } from "@/lib/seen-places";

/** A card is seen when half of it stays on screen for a second (MESITA-7470). */
const HALF = 0.5;
const DWELL_MS = 1000;

/** Put inside a place's card: a hidden marker that watches its parent, the
 *  card, as PremierAdBeacon does, and counts one view of the place. A card
 *  that only loaded, or that a scroll flew past, is not a view. */
export function SeenBeacon({ placeId, source }: { placeId: string; source: "search" | "memo" }) {
  const marker = useRef<HTMLSpanElement>(null);
  useEffect(() => {
    const card = marker.current?.parentElement;
    if (!card || typeof IntersectionObserver === "undefined") return;
    let dwell: ReturnType<typeof setTimeout> | null = null;
    const stop = () => {
      if (dwell) clearTimeout(dwell);
      dwell = null;
    };
    const watch = new IntersectionObserver(
      (entries) => {
        const last = entries[entries.length - 1];
        if (!last.isIntersecting || last.intersectionRatio < HALF) return stop();
        dwell ??= setTimeout(() => {
          watch.disconnect();
          noteSeen(placeId, source);
        }, DWELL_MS);
      },
      { threshold: HALF },
    );
    watch.observe(card);
    return () => {
      stop();
      watch.disconnect();
    };
  }, [placeId, source]);
  return <span ref={marker} hidden data-seen-beacon />;
}
