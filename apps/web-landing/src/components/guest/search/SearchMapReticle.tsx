"use client";

// THE SEARCH RING (split from SearchMap.tsx, MESITA-7057).

import { cn } from "@/lib/utils";
import { RING_INSET } from "./search-utils";
import {
  SIGHT_BOTTOM_CSS,
  SIGHT_LEFT_CSS,
  SIGHT_RIGHT_CSS,
  SIGHT_MID_TOP,
  SIGHT_TOP_CSS,
} from "./search-catalog-overlays";

/** The search ring's diameter: RING_INSET of the clear window's smaller
 *  side — its full width, or its height between the chips and the cards
 *  (MESITA-3020; MESITA-2511 measured the whole canvas), the server's
 *  screen radius on screen. Container units of the map's box. */
const SEARCH_RING_SIZE = `min(calc(${
  Math.round(RING_INSET * 1000) / 10
}cqw * (${SIGHT_RIGHT_CSS} - ${SIGHT_LEFT_CSS})), calc(${
  Math.round(RING_INSET * 1000) / 10
}cqh * (${SIGHT_BOTTOM_CSS} - ${SIGHT_TOP_CSS})))`;

/** Screen-fixed sight at the clear window's middle (MESITA-3020; MESITA-2448,
 *  MESITA-2514) — the catalog fetch point, marked by ONE
 *  DISCREET WHITE RING for the search radius (Pato, MESITA-2908: "draw the
 *  circle of the radious, but only one circle, not two, make the radious
 *  kinda white, like really discreet and pretty"). MESITA-2906 had removed
 *  both dashed rings; the inner density ring (MESITA-2773) stays gone. A
 *  solid 3px white line with a thin dark outline and a soft glow, so it
 *  reads on the light basemap (MESITA-2912: "a bit more visible"; MESITA-2908
 *  drew 2px at 85% with a hair halo), and a whisper of white fill. It pulses during a load; the cross
 *  that sat at its centre is gone (MESITA-2917). Screen CSS, never map geometry (MESITA-2847: it rides the
 *  cross in real time). */
const RING_CLASS =
  "absolute top-1/2 left-1/2 aspect-square -translate-x-1/2 -translate-y-1/2 rounded-full border-[3px] border-ds-paper bg-ds-paper/[0.06] shadow-[0_0_0_1px_rgba(0,0,0,0.18),inset_0_0_0_0.5px_rgba(0,0,0,0.10),0_1px_6px_rgba(0,0,0,0.12)]";

export function SearchMapReticle({ searching }: { searching: boolean }) {
  // The ring rides the measured clear window (MESITA-3020) through CSS
  // variables SearchClient writes (MESITA-3035): always centred between the
  // chips and the cards, whatever the phone's height, with no re-render.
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
      {/* No cross (Pato, MESITA-2917: "remove the cruz as the center, the
          circle is enough"): the ring alone marks the sight, and it is
          what pulses while a load is in flight. */}
      <div
        className={cn(RING_CLASS, searching && "animate-pulse")}
        style={{ width: SEARCH_RING_SIZE }}
        data-search-ring
      />
    </div>
  );
}
