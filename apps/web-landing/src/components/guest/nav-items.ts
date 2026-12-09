import type { ComponentType } from "react";
import { House, Search, Smartphone } from "lucide-react";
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
};

export const NAV_ITEMS: readonly NavItem[] = [
  { href: routeHref("home"), Icon: House, labelKey: "guest.nav.home", tab: "home" },
  { href: routeHref("search"), Icon: Search, labelKey: "guest.nav.search", tab: "search" },
  { href: routeHref("app"), Icon: Smartphone, labelKey: "guest.nav.app", tab: "app" },
];
