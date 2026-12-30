import { MAP_WAIT_CLASS } from "@/lib/map-defaults";
import { cn } from "@/lib/utils";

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
