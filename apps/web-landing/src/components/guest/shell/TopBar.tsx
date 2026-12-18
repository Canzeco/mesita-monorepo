"use client";

import Image from "next/image";
import Link from "next/link";
import { useT } from "@/i18n/useT";
import { cn } from "@/lib/utils";
import { NAV_ITEMS } from "../nav-items";
import { routeHref } from "../routes";
import { useLitTab } from "../use-lit-tab";

// THE WIDE TOP BAR (MESITA-7434, Pato 2026-12-18: "move sidebar menu to the
// top … when wide, put [it] on the top"; the wine side bar of MESITA-7100 is
// gone). From lg (1024px) up, a wine 64px band across the window's top,
// sticky (MESITA-7435, Pato: "make th header black or wine"): the white
// Mesita mark and the word at the left, the phone bar's items (nav-items.ts),
// in its order, as words centred in the band ("centralize … the top menu").
// The page you are on is white and semibold on a faint white pill; the rest
// are white at 80%.
//
// Below lg the phone header and the bottom bar, never this bar
// (MESITA-7103, Pato 2026-12-15: "if the screen is narrow, bottom menu").
export function TopBar() {
  const t = useT();
  const lit = useLitTab();
  return (
    <header
      className="guest-web sticky top-0 z-40 hidden h-16 w-full shrink-0 items-center bg-[#940543] px-6 text-white lg:flex xl:px-10"
      data-guest-top-bar
    >
      <Link
        href={routeHref("discover")}
        className="relative z-10 flex items-center gap-2 rounded-lg py-1 text-[22px] tracking-[-0.03em] text-white outline-none focus-visible:ring-2 focus-visible:ring-white"
        data-home-wordmark
      >
        <Image src="/brand/mark-white.svg" alt="" width={28} height={28} className="size-7" />
        <span className="font-extrabold">Mesita</span>
      </Link>
      <nav aria-label={t("guest.nav.label")} className="absolute inset-x-0 flex items-center justify-center gap-1 pointer-events-none [&>a]:pointer-events-auto">
        {NAV_ITEMS.map(({ href, labelKey, tab }) => {
          const on = lit === tab;
          return (
            <Link
              key={href}
              href={href}
              aria-current={on ? "page" : undefined}
              className={cn(
                "flex h-10 items-center rounded-full px-4 text-[15px] whitespace-nowrap transition outline-none hover:bg-white/10 hover:text-white focus-visible:ring-2 focus-visible:ring-white",
                on ? "bg-white/15 font-semibold text-white" : "font-medium text-white/80",
              )}
            >
              {t(labelKey)}
            </Link>
          );
        })}
      </nav>
    </header>
  );
}
