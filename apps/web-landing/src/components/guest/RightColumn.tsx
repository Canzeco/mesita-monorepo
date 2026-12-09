"use client";

import type { ReactNode } from "react";
import { usePathname } from "next/navigation";
import { GetTheApp } from "./GetTheApp";
import { routeHref } from "./routes";

// THE DESKTOP'S RIGHT COLUMN (MESITA-6431, MESITA-6435): 380px, from lg up.
// It is the place column: the @place slot (MESITA-6437) fills it with a
// selected place, which scrolls on its own, else with Get the app. On /app it
// stays empty: the centre already is the download page, and the QR does not
// show twice.
//
// BELOW lg THE COLUMN IS NOT A BOX (`contents`): a place opened from a card
// is a fixed full screen of its own (components/guest/place/PlaceLayer), and
// a fixed child of a hidden box would never show. Everything else the slot
// draws is hidden below lg by itself.
export function RightColumn({ children }: { children?: ReactNode }) {
  return (
    <aside
      className="guest-web contents lg:border-border lg:bg-background lg:sticky lg:top-0 lg:block lg:h-dvh lg:overflow-y-auto lg:border-l scrollbar-thin-dark"
      data-guest-right
    >
      {children ?? <RightColumnIdle />}
    </aside>
  );
}

/** Nothing selected: Get the app, from lg up; nothing on /app. */
export function RightColumnIdle() {
  const pathname = usePathname() ?? "/";
  if (pathname === routeHref("app")) return null;
  return (
    <div className="hidden p-4 lg:block">
      <GetTheApp />
    </div>
  );
}
