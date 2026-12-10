"use client";

import type { ReactNode } from "react";

// THE PLACE SLOT. Since MESITA-6563 it draws no box at any width: a place
// is the centred modal (overlay/SlideOverShell). History: THE PLACE PANEL (MESITA-6504; the right column of MESITA-6431 until then):
// from lg a rounded white panel floating over the map, just right of the
// list panel (whose width it reads from `--search-left`), 440px, 480px from xl.
// It is the place column: the @place slot (MESITA-6437) fills it with a
// selected place, which scrolls on its own. With nothing selected the column
// is gone (MESITA-6480): the idle marker below tells the shell to drop the
// third track and hides this box, so the page takes the full width. Get the
// app lives in the side menu's QR card and the Home top bar instead.
//
// BELOW lg THE COLUMN IS NOT A BOX (`contents`): a place opened from a card
// is a fixed full screen of its own (components/guest/place/PlaceLayer), and
// a fixed child of a hidden box would never show. Everything else the slot
// draws is hidden below lg by itself.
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
