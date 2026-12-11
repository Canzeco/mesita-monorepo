"use client";

import Image from "next/image";
import Link from "next/link";
import { usePathname } from "next/navigation";
import { useT } from "@/i18n/useT";
import { cn } from "@/lib/utils";
import { openAppDialog } from "../app/open-app-dialogs";
import { useLitTab } from "../use-lit-tab";
import { isAtRoute, routeHref } from "../routes";

// THE WIDE SIDE MENU (MESITA-6673, Pato 2026-12-11: "make mesita web a
// lateral menu again. it looks far cleaner for web"; it replaces MESITA-6611's
// top bar). From md (768px) up, a 220px wine column (#940543, brand-pink-800)
// down the window's left, sticky, the window's height, on every route
// (/business too):
//
//   ⌂ Mesita
//   (Home)
//    Search
//    Business
//   ...
//   [App]
//
// The white mark and "Mesita" link Home; Home, Search and Business are
// 15px rows, the lit one white with wine words; App sits at the foot, an
// ink pill, and opens the Get the app modal. Below md the phone header and
// the bottom bar stay, and /business its own wrapping header.
const ITEM =
  "flex h-11 w-full items-center rounded-[10px] px-4 text-[15px] whitespace-nowrap transition outline-none focus-visible:ring-2 focus-visible:ring-white focus-visible:ring-offset-2 focus-visible:ring-offset-[var(--brand-pink-800)]";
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
    <aside
      className="guest-web guest-dark sticky top-0 hidden h-dvh w-[220px] shrink-0 flex-col gap-8 bg-[var(--brand-pink-800)] px-4 py-6 text-white md:flex"
      data-guest-top-bar
    >
      <Link
        href={routeHref("home")}
        className="flex items-center gap-2.5 rounded-lg px-2 text-2xl tracking-[-0.03em] outline-none focus-visible:ring-2 focus-visible:ring-white"
        data-home-wordmark
      >
        <Image src="/brand/mark-white.svg" alt="" width={30} height={30} className="size-[30px]" />
        <span className="font-extrabold">Mesita</span>
      </Link>
      <nav aria-label={t("guest.nav.label")} className="flex flex-col gap-1">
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
        className="mt-auto flex h-11 items-center justify-center rounded-[10px] bg-[#141414] px-6 text-[15px] font-bold text-white transition outline-none hover:opacity-90 focus-visible:ring-2 focus-visible:ring-white focus-visible:ring-offset-2 focus-visible:ring-offset-[var(--brand-pink-800)] active:scale-[0.98]"
        data-get-app
      >
        {t("guest.nav.app")}
      </Link>
    </aside>
  );
}
