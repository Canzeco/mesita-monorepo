import { REFERRALS_OPEN } from "@/lib/referrals-open";
import { routeHref, type GuestTab } from "./routes";

// THE MENU (MESITA-8168, Pato 2026-12-30: "Guide, Add, Products, About",
// "return to add"): Mesita Guide, Add a Place, Mesita Products and About
// Mesita, with Referrals after them while it is open (MESITA-7215). The wide
// top bar and the phone's header draw this same list. The web never signs
// anyone in.

type NavItem = {
  href: string;
  /** The catalog key of its label (i18n/locales). */
  labelKey: string;
  /** The tab this item is; routes.ts says which screens light it. */
  tab: GuestTab;
};

export const NAV_ITEMS: readonly NavItem[] = [
  {
    href: routeHref("discover"),
    labelKey: "guest.nav.discover",
    tab: "discover",
  },
  { href: routeHref("add"), labelKey: "guest.nav.add", tab: "add" },
  {
    href: routeHref("products"),
    labelKey: "guest.nav.products",
    tab: "products",
  },
  { href: routeHref("mesita"), labelKey: "guest.nav.mesita", tab: "mesita" },
  ...(REFERRALS_OPEN
    ? [
        {
          href: routeHref("referrals"),
          labelKey: "guest.nav.referrals",
          tab: "referrals",
        } as const,
      ]
    : []),
];
