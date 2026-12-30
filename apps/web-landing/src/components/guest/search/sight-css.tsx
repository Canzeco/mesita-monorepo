import { MAP_WAIT_CLASS } from "@/lib/map-defaults";
import { cn } from "@/lib/utils";

/** The measured clear window's edges (sight-frame.ts), as CSS SearchClient's
 *  map frame feeds (MESITA-3035); the fallbacks are the fixed 38% sight. */
export const SIGHT_TOP_CSS = "var(--sight-top, 0)";
export const SIGHT_BOTTOM_CSS = "var(--sight-bottom, 0.76)";
/** The clear window's sides (MESITA-6504): the floating panels' edge. */
export const SIGHT_LEFT_CSS = "var(--sight-left, 0)";
export const SIGHT_RIGHT_CSS = "var(--sight-right, 1)";
/** The sight's `top`: the clear window's middle. */
export const SIGHT_MID_TOP = `calc((${SIGHT_TOP_CSS} + ${SIGHT_BOTTOM_CSS}) * 50%)`;

/** The map before its tiles paint: a solid green veil (MESITA-4803; no
 *  pulse, its see-through beat tinted the drawn map, MESITA-4814). SearchMap
 *  holds it until the tiles land; search/loading.tsx draws the same one
 *  (MESITA-2701). z-10: over the canvas, under the floating rail and the panel. */
export function MapVeil() {
  return (
    <div aria-hidden className="pointer-events-none absolute inset-0 z-10">
      <div className={cn("absolute inset-0", MAP_WAIT_CLASS)} />
    </div>
  );
}
