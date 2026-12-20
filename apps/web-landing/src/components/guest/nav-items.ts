import type { ComponentType } from "react";
import { ChartLine, CirclePlus, Compass, Gift, Smartphone, Store } from "lucide-react";
import { REFERRALS_OPEN } from "@/lib/referrals-open";
import { routeHref, type GuestTab } from "./routes";

// THE PHONE BAR'S ITEMS (MESITA-6826): Discover · Add · For Consumers ·
// For Businesses (Pato, MESITA-7384), with Referrals after Add while it is open (MESITA-7215). The
// wide top bar draws the same list (shell/TopBar), plus For Investors, which
// the phone bar leaves out (`wideOnly`, MESITA-7543).
// For Consumers opens /consumer-app, the page with Get the app's QR; the web
// never signs anyone in.

type NavItem = {
  href: string;
  /** Lucide-shaped. */
  Icon: ComponentType<{ className?: string; strokeWidth?: number }>;
  /** The catalog key of its label (i18n/locales). */
  labelKey: string;
  /** The tab this item is; routes.ts says which screens light it. */
  tab: GuestTab;
  /** The wide top bar only, never the phone's bottom bar (MESITA-7543). */
  wideOnly?: boolean;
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
  // because guests use the phone app; a shop for the places (MESITA-7384).
  { href: routeHref("consumerApp"), Icon: Smartphone, labelKey: "guest.nav.consumerApp", tab: "consumerApp" },
  { href: routeHref("businessPortal"), Icon: Store, labelKey: "guest.nav.businessApp", tab: "businessPortal" },
  // For Investors (MESITA-7543, Pato 2026-12-20: "add a third section called
  // for investors, but only visible on web"): the wide top bar only.
  { href: routeHref("investors"), Icon: ChartLine, labelKey: "guest.nav.investors", tab: "investors", wideOnly: true },
];
