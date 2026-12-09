import type { ComponentType } from "react";
import { House, Search, User } from "lucide-react";
import { MesitaMark } from "@/components/brand/MesitaMark";
import { routeHref, type GuestTab } from "./routes";

// THE MENU'S FOUR ITEMS (MESITA-6431, MESITA-6435): Home · Search · Sign in ·
// About, the same on the desktop's side menu and the phone's bottom bar.
// Imported from the old guest web's ANONYMOUS_ITEMS (MESITA-4246: Home,
// Search, Sign), with About added. Sign in opens /app, the download page:
// the web never signs anyone in.
//
// ABOUT WEARS THE MESITA MARK (MESITA-6431 corrections), so Home wears
// lucide's House: the two cannot both carry the mark.

export type NavItem = {
  href: string;
  /** Lucide-shaped, so the mark fits beside the glyphs. */
  Icon: ComponentType<{ className?: string; strokeWidth?: number }>;
  /** The catalog key of its label (i18n/locales). */
  labelKey: string;
  /** The tab this item is; routes.ts says which screens light it. */
  tab: GuestTab;
};

export const NAV_ITEMS: readonly NavItem[] = [
  { href: routeHref("home"), Icon: House, labelKey: "guest.nav.home", tab: "home" },
  { href: routeHref("search"), Icon: Search, labelKey: "guest.nav.search", tab: "search" },
  { href: routeHref("app"), Icon: User, labelKey: "guest.nav.sign", tab: "sign" },
  { href: routeHref("about"), Icon: MesitaMark, labelKey: "guest.nav.about", tab: "about" },
];
