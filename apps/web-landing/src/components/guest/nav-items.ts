import type { ComponentType } from "react";
import { Compass, Smartphone } from "lucide-react";
import { routeHref, type GuestTab } from "./routes";

// THE MENU'S THREE ITEMS (MESITA-6485, Pato 2026-12-09: "Home Search App,
// not sign in, but app"): the same in the top menu (md up) and the phone's
// bottom bar. App opens /app, which lists every Mesita app and links About;
// the web never signs anyone in.

export type NavItem = {
  href: string;
  /** Lucide-shaped. */
  Icon: ComponentType<{ className?: string; strokeWidth?: number }>;
  /** The catalog key of its label (i18n/locales). */
  labelKey: string;
  /** The tab this item is; routes.ts says which screens light it. */
  tab: GuestTab;
  /** Draw the Mesita mark in place of Icon on the phone's bar (MESITA-6705). */
  mark?: boolean;
};

export const NAV_ITEMS: readonly NavItem[] = [
  // Discover (MESITA-6683): Home and Search merged; `/` is Search's screen.
  // The phone's bar draws the Mesita mark for it (MESITA-6705, Pato: "usa el
  // logo de Mesita, no la brújula"); Compass stays for anything else.
  { href: routeHref("home"), Icon: Compass, labelKey: "guest.nav.discover", tab: "home", mark: true },
  { href: routeHref("app"), Icon: Smartphone, labelKey: "guest.nav.app", tab: "app" },
];
