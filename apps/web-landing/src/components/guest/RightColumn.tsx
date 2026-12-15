"use client";

import type { ReactNode } from "react";

// THE PLACE SLOT (MESITA-6437, MESITA-6563). It draws no box at any width
// (`contents`): the @place slot fills it with a selected place, which draws
// itself as the centred modal from md (overlay/SlideOverShell) and as a
// fixed full screen below (place/PlaceLayer). With nothing selected the slot
// holds only the idle marker below. The name is the right column it once
// was.
export function RightColumn({ children }: { children?: ReactNode }) {
  return (
    <aside
      className="guest-web contents"
      data-guest-right
    >
      {children ?? <RightColumnIdle />}
    </aside>
  );
}

/** Nothing selected: an empty marker the shell reads (MESITA-6480). */
export function RightColumnIdle() {
  return <div hidden data-right-idle />;
}
