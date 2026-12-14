import type { ComponentType } from "react";
import { CirclePlus, Compass, Smartphone } from "lucide-react";
import { routeHref, type GuestTab } from "./routes";

// THE PHONE BAR'S THREE ITEMS (MESITA-6826, Pato 2026-12-13: "in the guest
// version in the bottom menu i want three things. (create, discover, app) in
// web version"): Discover · Create · App since MESITA-6843, as the wide side menu starts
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
  // Create wears the AI sparkles, as in the side menu (MESITA-6711).
  { href: routeHref("create"), Icon: CirclePlus, labelKey: "guest.nav.create", tab: "create" },
  { href: routeHref("app"), Icon: Smartphone, labelKey: "guest.nav.app", tab: "app" },
];
