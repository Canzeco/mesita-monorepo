"use client";

import { usePathname, useSelectedLayoutSegment } from "next/navigation";
import { isAtRoute, tabFor, type GuestTab } from "./routes";

/** THE TAB THE MENU LIGHTS (MESITA-6456). The address names it (routes.ts),
 *  but a place opened from a card over Discover keeps Discover behind it:
 *  the address says /place/<id> while the guest layout's page is still
 *  Search's screen (the @place slot intercepted the card). The page the
 *  layout shows wins there; a place opened any other way lights `home`, as
 *  its row says. Both light Discover. The top menu and the bottom bar read
 *  this one hook. */
export function useLitTab(): GuestTab | null {
  const pathname = usePathname() ?? "/";
  // The guest layout's page segment ("search", "place", "add"…); null
  // outside the group. `/` is "search": the proxy draws it from /search.
  const behind = useSelectedLayoutSegment();
  if (behind === "search" && isAtRoute(pathname, "/place")) return "search";
  return tabFor(pathname);
}
