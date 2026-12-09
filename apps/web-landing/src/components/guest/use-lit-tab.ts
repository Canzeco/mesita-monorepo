"use client";

import { usePathname, useSelectedLayoutSegment } from "next/navigation";
import { isAtRoute, tabFor, type GuestTab } from "./routes";

/** THE TAB THE MENU LIGHTS (MESITA-6456). The address names it (routes.ts),
 *  but a place opened from a card over Search keeps Search behind it: the
 *  address says /place/<id> while the guest layout's page is still Search
 *  (the @place slot intercepted the card). The page the layout shows wins
 *  there; a place opened any other way lights Home, as its row says. The
 *  menu, the icon rail and the bottom bar read this one hook. */
export function useLitTab(): GuestTab | null {
  const pathname = usePathname() ?? "/";
  // The guest layout's page segment ("search", "place", "home"…); null
  // outside the group (`/` draws the shell from app/page.tsx).
  const behind = useSelectedLayoutSegment();
  if (behind === "search" && isAtRoute(pathname, "/place")) return "search";
  return tabFor(pathname);
}
