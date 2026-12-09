import { SlideOverShell } from "@/components/guest/overlay/SlideOverShell";

// EVERY PLACE OPENED FROM A CARD (MESITA-6437; the old guest web's
// @modal/(.)place/layout.tsx). From lg the place sits in the right column,
// which scrolls on its own, while the feed stays in the centre. Below md each
// screen under here is a PlaceLayer: a full screen over the shell, the bottom
// bar under it, with Back. On a tablet (md to lg, MESITA-6442) it slides in
// over the feed, beside the icon rail: the shell lives here, in the layout,
// so it slides once while the skeleton turns into the place.
//
// Below lg the wrapper is `contents`: the shell's grid has two columns on a
// tablet, and this box must not take a cell of its own.
export default function PlaceSlotLayout({ children }: { children: React.ReactNode }) {
  return (
    <div className="contents lg:flex lg:h-full lg:min-h-0 lg:flex-1 lg:flex-col">
      <SlideOverShell>{children}</SlideOverShell>
    </div>
  );
}
