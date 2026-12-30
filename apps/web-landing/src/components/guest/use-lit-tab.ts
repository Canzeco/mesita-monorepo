"use client";

import { usePathname } from "next/navigation";
import { tabFor, type GuestTab } from "./routes";

/** THE TAB THE MENU LIGHTS (MESITA-6456): the address names it (routes.ts).
 *  A place, opened from a card over Discover or pasted, lights Discover. The
 *  top bar and the phone's header read this one hook. */
export function useLitTab(): GuestTab | null {
  return tabFor(usePathname() ?? "/discover");
}
