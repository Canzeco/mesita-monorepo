import type { ComponentType } from "react";
import { CirclePlus, Compass } from "lucide-react";
import { PhoneStore, PhoneYum } from "./icons/phone-apps";
import { routeHref, type GuestTab } from "./routes";

// THE PHONE BAR'S FOUR ITEMS (MESITA-6826, MESITA-6886): Discover · Add ·
// Consumers · Businesses, as the wide top menu has (shell/TopBar).
// Consumers opens /app, the Consumers page with Get the app's QR; the web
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
  // Discover (MESITA-6683): `/`, Search's screen; a compass (MESITA-6847).
  { href: routeHref("home"), Icon: Compass, labelKey: "guest.nav.discover", tab: "home" },
  // Add (the `create` tab, MESITA-6890): Referrals lives inside its page.
  { href: routeHref("create"), Icon: CirclePlus, labelKey: "guest.nav.create", tab: "create" },
  // Consumers and Businesses (MESITA-6984): the two apps' pages, each icon a
  // phone.
  { href: routeHref("app"), Icon: PhoneYum, labelKey: "guest.nav.consumerApp", tab: "app" },
  { href: routeHref("business"), Icon: PhoneStore, labelKey: "guest.nav.businessApp", tab: "business" },
];
