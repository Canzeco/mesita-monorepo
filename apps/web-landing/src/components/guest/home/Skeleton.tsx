import { cn } from "@/lib/utils";

// Skeleton primitives, imported from the old guest web (MESITA-6436), for loading states that know their layout.
// ONE LOOK (Pato, MESITA-5317): every bone is `bg-bone` (a step darker than
// the page, so it reads on white panels and the grey ground) and still: no
// pulse anywhere. On a black card use BONE_ON_INK. The frame around the bones
// (headers, panels, bars, fixed words, pinned buttons) is the real page's.
// Prefer these over a centered spinner whenever the destination's shape is
// known (lists, cards, detail pages): the page appears to "arrive" instead
// of blinking through a blank spinner frame.

/** A bone on a black surface (the Credits box, the Loyalty Card, Offers'
 *  header). */
export const BONE_ON_INK = "bg-paper/15";

export function Skeleton({ className }: { className?: string }) {
  return (
    <div
      aria-hidden
      className={cn("bg-bone rounded-lg", className)}
    />
  );
}
