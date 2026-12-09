"use client";

// Imported from the old guest web (MESITA-6436): the ad impression, as it
// sent it.

import { useEffect, useRef } from "react";
import { notePremierAd } from "@/lib/premier-ads";

/** Half the card on screen counts as seen (MESITA-6058). */
const SEEN = 0.5;

/** Counts an ad slot that reached the screen, once per tab (MESITA-4460).
 *  ON SCREEN, NOT ON MOUNT (MESITA-6058): a card mounted below the fold, or
 *  in a rail scrolled sideways, is not an impression. The beacon is a hidden
 *  marker inside the card and watches its parent, the card itself, until half
 *  of it shows; then it reports once and stops watching. */
export function PremierAdBeacon({ placeId, ad }: { placeId: string; ad: boolean }) {
  const marker = useRef<HTMLSpanElement>(null);
  useEffect(() => {
    const card = marker.current?.parentElement;
    if (!ad || !card || typeof IntersectionObserver === "undefined") return;
    const watch = new IntersectionObserver(
      (entries) => {
        if (!entries.some((e) => e.isIntersecting && e.intersectionRatio >= SEEN)) return;
        watch.disconnect();
        notePremierAd(placeId, "impression");
      },
      { threshold: SEEN },
    );
    watch.observe(card);
    return () => watch.disconnect();
  }, [placeId, ad]);
  return ad ? <span ref={marker} hidden data-premier-beacon /> : null;
}
