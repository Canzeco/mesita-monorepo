import type { ComponentType } from "react";
import { AppWindow, CirclePlus, Compass, Gift, Smartphone } from "lucide-react";
import { REFERRALS_OPEN } from "@/lib/referrals-open";
import { routeHref, type GuestTab } from "./routes";

// THE PHONE BAR'S ITEMS (MESITA-6826): Discover · Add · Consumer App ·
// Business Portal (Pato, MESITA-7264), with Referrals after Add while it is open (MESITA-7215). The
// wide side bar draws the same list (shell/SideBar).
// Consumer App opens /consumer-app, the page with Get the app's QR; the web
// never signs anyone in.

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
  // Discover (MESITA-6683): the map; a compass (MESITA-6847).
  { href: routeHref("discover"), Icon: Compass, labelKey: "guest.nav.discover", tab: "discover" },
  // Add (MESITA-6890).
  { href: routeHref("add"), Icon: CirclePlus, labelKey: "guest.nav.create", tab: "add" },
  ...(REFERRALS_OPEN
    ? [{ href: routeHref("referrals"), Icon: Gift, labelKey: "guest.nav.referrals", tab: "referrals" } as const]
    : []),
  // Consumers and Businesses (MESITA-6984): the two apps' pages. A phone,
  // because guests use the phone app; a webpage, because places use Mesita on
  // the web (MESITA-7249).
  { href: routeHref("consumerApp"), Icon: Smartphone, labelKey: "guest.nav.consumerApp", tab: "consumerApp" },
  { href: routeHref("businessPortal"), Icon: AppWindow, labelKey: "guest.nav.businessApp", tab: "businessPortal" },
];
