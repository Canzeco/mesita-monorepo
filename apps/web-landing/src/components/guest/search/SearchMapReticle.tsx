"use client";

// THE SEARCH RING: the area the map searches (removed by MESITA-8176, back in
// MESITA-8191).

import { cn } from "@/lib/utils";
import { RING_INSET } from "./search-utils";
import {
  SIGHT_BOTTOM_CSS,
  SIGHT_LEFT_CSS,
  SIGHT_RIGHT_CSS,
  SIGHT_MID_TOP,
  SIGHT_TOP_CSS,
} from "./sight-css";

/** The search ring's diameter: RING_INSET of the clear window's smaller
 *  side, its full width or its height under the chips (MESITA-3020): the
 *  server's search radius on screen. Container units of the map's box. */
const SEARCH_RING_SIZE = `min(calc(${
  Math.round(RING_INSET * 1000) / 10
}cqw * (${SIGHT_RIGHT_CSS} - ${SIGHT_LEFT_CSS})), calc(${
  Math.round(RING_INSET * 1000) / 10
}cqh * (${SIGHT_BOTTOM_CSS} - ${SIGHT_TOP_CSS})))`;

/** One white ring at the clear window's middle, with a thin dark outline so it
 *  reads on the light map (Pato, MESITA-2908: "only one circle ... really
 *  discreet and pretty"; MESITA-8191: "return the circle of the radius of the
 *  search area, super important"). Screen CSS, never map geometry, so it holds
 *  still while the map moves. It pulses during a load. */
const RING_CLASS =
  "absolute top-1/2 left-1/2 aspect-square -translate-x-1/2 -translate-y-1/2 rounded-full border-[3px] border-ds-paper bg-ds-paper/[0.06] shadow-[0_0_0_1px_rgba(0,0,0,0.18),inset_0_0_0_0.5px_rgba(0,0,0,0.10),0_1px_6px_rgba(0,0,0,0.12)]";

export function SearchMapReticle({ searching }: { searching: boolean }) {
  // The ring rides the measured clear window (MESITA-3020) through CSS
  // variables SearchClient writes (MESITA-3035): always centred in what
  // the chips and the panel leave, with no re-render.
  return (
    <div
      aria-hidden
      className="pointer-events-none absolute z-[15] flex -translate-y-1/2 justify-center"
      style={{
        top: SIGHT_MID_TOP,
        left: `calc(${SIGHT_LEFT_CSS} * 100%)`,
        right: `calc((1 - ${SIGHT_RIGHT_CSS}) * 100%)`,
      }}
      data-search-sight
    >
      <div
        className={cn(RING_CLASS, searching && "motion-safe:animate-pulse")}
        style={{ width: SEARCH_RING_SIZE }}
        data-search-ring
      />
    </div>
  );
}
