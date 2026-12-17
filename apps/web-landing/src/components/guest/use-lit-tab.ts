"use client";

import { usePathname } from "next/navigation";
import { tabFor, type GuestTab } from "./routes";

/** THE TAB THE MENU LIGHTS (MESITA-6456): the address names it (routes.ts).
 *  A place, opened from a card over Discover or pasted, lights Discover. The
 *  side bar and the bottom bar read this one hook. */
export function useLitTab(): GuestTab | null {
  return tabFor(usePathname() ?? "/discover");
}
