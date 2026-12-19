"use client";

import Link from "next/link";
import { useT } from "@/i18n/useT";
import { cn } from "@/lib/utils";
import { NAV_ITEMS } from "../nav-items";
import { routeHref } from "../routes";
import { useLitTab } from "../use-lit-tab";

// THE WIDE TOP BAR (MESITA-7434, Pato 2026-12-18: "move sidebar menu to the
// top … when wide, put [it] on the top"; the wine side bar of MESITA-7100 is
// gone). From lg (1024px) up, a white 64px band across the window's top with
// a hairline under it, sticky (MESITA-7441, Pato 2026-12-18: "more modern
// design colors. that gray and menu look like a 2010s page"; the wine band of
// MESITA-7435 is gone): the wine Mesita mark and the word at the left, the
// phone bar's items (nav-items.ts), in its order, as words centred in the
// band. The page you are on is wine and semibold on a pale pink pill; the
// rest are grey.
//
// Below lg the phone header and the bottom bar, never this bar
// (MESITA-7103, Pato 2026-12-15: "if the screen is narrow, bottom menu").
export function TopBar() {
  const t = useT();
  const lit = useLitTab();
  return (
    <header
      className="guest-web sticky top-0 z-40 hidden h-16 w-full shrink-0 items-center border-b border-[#e9e8ee] bg-white px-6 text-[#4a4550] lg:flex xl:px-10"
      data-guest-top-bar
    >
      <Link
        href={routeHref("discover")}
        className="relative z-10 flex items-center gap-2 rounded-lg py-1 text-[22px] tracking-[-0.03em] text-[#940543] outline-none focus-visible:ring-2 focus-visible:ring-[#940543]"
        data-home-wordmark
      >
        {/* The mark in wine: the white SVG as a mask (the brand's colour mark is pink). */}
        <span aria-hidden className="size-7 bg-[#940543] [mask:url(/brand/mark-white.svg)_center/contain_no-repeat]" />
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
                "flex h-10 items-center rounded-full px-4 text-[15px] whitespace-nowrap transition outline-none hover:bg-[#f5f4f7] hover:text-[#1d1a20] focus-visible:ring-2 focus-visible:ring-[#940543]",
                on ? "bg-[#fbe7ef] font-semibold text-[#85043c] hover:bg-[#fbe7ef] hover:text-[#85043c]" : "font-medium text-[#4a4550]",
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
