import type { ComponentType } from "react";
import { CirclePlus, Compass } from "lucide-react";
import { PhoneStore, PhoneYum } from "./icons/phone-apps";
import { routeHref, type GuestTab } from "./routes";

// THE PHONE BAR'S FOUR ITEMS (three until MESITA-6886) (MESITA-6826, Pato 2026-12-13: "in the guest
// version in the bottom menu i want three things. (create, discover, app) in
// web version"): Discover · Add (Create until MESITA-6890) · Consumer App · Business App since MESITA-6886, as the wide top menu has
// (shell/TopBar). App opens /app, the Consumers page with Get the app's QR;
// the web never signs anyone in.

export type NavItem = {
  href: string;
  /** Lucide-shaped. */
  Icon: ComponentType<{ className?: string; strokeWidth?: number }>;
  /** The catalog key of its label (i18n/locales). */
  labelKey: string;
  /** The tab this item is; routes.ts says which screens light it. */
  tab: GuestTab;
};

export const NAV_ITEMS: readonly NavItem[] = [
  // Discover (MESITA-6683): Home and Search merged; `/` is Search's screen.
  // The compass on the phone's bar too (MESITA-6847, Pato 2026-12-13:
  // "don't use that logo for discover, use a brujula"; MESITA-6705 had put
  // the Mesita mark there).
  { href: routeHref("home"), Icon: Compass, labelKey: "guest.nav.discover", tab: "home" },
  // Create and Get App (MESITA-6886, Pato: "Mesita. Discover. Create. Get
  // App."): Referrals lives inside the Create page, both apps inside Get App
  // (/app). The wide top menu has the same four.
  { href: routeHref("create"), Icon: CirclePlus, labelKey: "guest.nav.create", tab: "create" },
  // Consumers and Businesses (MESITA-6886, canvas G; named so and drawn in a
  // phone since MESITA-6984): the two apps' pages.
  { href: routeHref("app"), Icon: PhoneYum, labelKey: "guest.nav.consumerApp", tab: "app" },
  { href: routeHref("business"), Icon: PhoneStore, labelKey: "guest.nav.businessApp", tab: "business" },
];
