"use client";

import Image from "next/image";
import Link from "next/link";
import { usePathname } from "next/navigation";
import { useT } from "@/i18n/useT";
import { cn } from "@/lib/utils";
import { openAppDialog } from "../app/open-app-dialogs";
import { useLitTab } from "../use-lit-tab";
import { isAtRoute, routeHref } from "../routes";

// THE WIDE TOP BAR (MESITA-6611, Pato 2026-12-10: "no me gusta la barra
// lateral, lo vamos a hacer arriba"). From md (768px) up, a 72px wine band
// (#940543, brand-pink-800; MESITA-6651) across the window's top, 40px in at
// the sides:
//
//   ⌂ Mesita   Home  Search  (Business)                              [App]
//
// ONE MENU ON EVERY ROUTE (MESITA-6665, Pato on /business's own header:
// "the menu must be the same on every route. i like that menu but put app
// at the right and in black"): the white mark and "Mesita" link Home; Home,
// Search and Business are 15px word pills, the lit one white with wine
// words; App sits at the right, an ink pill, and opens the Get the app
// modal. Add a place and the city select left the bar (same issue: "the
// location must be selected in the home or search"): the city is picked in
// Home's plum header and on Search's map. /business shows this bar too from
// md; below md that page keeps its own wrapping header and the other routes
// the phone header and the bottom bar. Not sticky: Home and Search fill the
// window under it (WIDE_PAGE_H).
const ITEM =
  "flex h-10 shrink-0 items-center rounded-full px-3.5 text-[15px] whitespace-nowrap transition outline-none focus-visible:ring-2 focus-visible:ring-white focus-visible:ring-offset-2 focus-visible:ring-offset-[var(--brand-pink-800)] lg:px-[18px]";
const ITEM_ON = "bg-white font-bold text-[var(--brand-pink-800)]";
const ITEM_OFF = "font-semibold text-white hover:bg-white/15";

export function TopBar() {
  const t = useT();
  const lit = useLitTab();
  const pathname = usePathname() ?? "/";
  const business = isAtRoute(pathname, routeHref("business"));
  const items: [string, string, boolean][] = [
    [routeHref("home"), t("guest.nav.home"), !business && lit === "home"],
    [routeHref("search"), t("guest.nav.search"), !business && lit === "search"],
    [routeHref("business"), t("guest.nav.business"), business],
  ];
  return (
    <header
      className="guest-web guest-dark hidden h-18 shrink-0 items-center gap-4 bg-[var(--brand-pink-800)] px-6 text-white md:flex lg:gap-8 lg:px-10"
      data-guest-top-bar
    >
      <Link
        href={routeHref("home")}
        className="flex shrink-0 items-center gap-2.5 rounded-lg text-2xl tracking-[-0.03em] outline-none focus-visible:ring-2 focus-visible:ring-white"
        data-home-wordmark
      >
        <Image src="/brand/mark-white.svg" alt="" width={30} height={30} className="size-[30px]" />
        <span className="font-extrabold">Mesita</span>
      </Link>
      <nav aria-label={t("guest.nav.label")} className="flex min-w-0 items-center gap-1">
        {items.map(([href, label, on]) => (
          <Link
            key={href}
            href={href}
            aria-current={on ? "page" : undefined}
            className={cn(ITEM, on ? ITEM_ON : ITEM_OFF)}
          >
            {label}
          </Link>
        ))}
      </nav>
      <Link
        href={routeHref("app")}
        // A plain click opens the Get the app modal (MESITA-6664); a
        // modified one still opens /app in a new tab.
        onClick={(e) => {
          if (e.metaKey || e.ctrlKey || e.shiftKey || e.altKey) return;
          e.preventDefault();
          openAppDialog("app");
        }}
        className="ml-auto flex h-11 shrink-0 items-center rounded-full bg-[#141414] px-6 text-[15px] font-bold text-white transition outline-none hover:opacity-90 focus-visible:ring-2 focus-visible:ring-white focus-visible:ring-offset-2 focus-visible:ring-offset-[var(--brand-pink-800)] active:scale-[0.98]"
        data-get-app
      >
        {t("guest.nav.app")}
      </Link>
    </header>
  );
}
