import type { ComponentType } from "react";
import { CirclePlus, Compass, Gift } from "lucide-react";
import { REFERRALS_OPEN } from "@/lib/referrals-open";
import { MesitaMark } from "./MesitaMark";
import { routeHref, type GuestTab } from "./routes";

// THE MENU (MESITA-8123, Pato 2026-12-28): Mesita · Discover · Add, with
// Referrals after them while it is open (MESITA-7215). The phone's bottom bar
// and the wide top bar draw this same list. The web never signs anyone in.

type NavItem = {
  href: string;
  /** Lucide-shaped. */
  Icon: ComponentType<{ className?: string; strokeWidth?: number }>;
  /** The catalog key of its label (i18n/locales). */
  labelKey: string;
  /** The tab this item is; routes.ts says which screens light it. */
  tab: GuestTab;
};

export const NAV_ITEMS: readonly NavItem[] = [
  { href: routeHref("mesita"), Icon: MesitaMark, labelKey: "guest.nav.mesita", tab: "mesita" },
  // Discover (MESITA-6683): the map; a compass (MESITA-6847).
  { href: routeHref("discover"), Icon: Compass, labelKey: "guest.nav.discover", tab: "discover" },
  // Add (MESITA-6890).
  { href: routeHref("add"), Icon: CirclePlus, labelKey: "guest.nav.create", tab: "add" },
  ...(REFERRALS_OPEN
    ? [{ href: routeHref("referrals"), Icon: Gift, labelKey: "guest.nav.referrals", tab: "referrals" } as const]
    : []),
];
