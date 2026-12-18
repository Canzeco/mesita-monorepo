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
// gone). From lg (1024px) up, a white 64px band across the window's top,
// sticky, over a hairline: the wine Mesita mark and the word at the left,
// the phone bar's items (nav-items.ts), in its order, as words at the right.
// The page you are on is ink and bold on a grey pill; the rest are grey.
//
// Below lg the phone header and the bottom bar, never this bar
// (MESITA-7103, Pato 2026-12-15: "if the screen is narrow, bottom menu").
export function TopBar() {
  const t = useT();
  const lit = useLitTab();
  return (
    <header
      className="guest-web sticky top-0 z-40 hidden h-16 w-full shrink-0 items-center justify-between gap-8 border-b border-black/[0.08] bg-white/95 px-6 text-[#171717] backdrop-blur lg:flex xl:px-10"
      data-guest-top-bar
    >
      <Link
        href={routeHref("discover")}
        className="flex items-center gap-2 rounded-lg py-1 text-[22px] tracking-[-0.03em] text-[#171717] outline-none focus-visible:ring-2 focus-visible:ring-[#171717]"
        data-home-wordmark
      >
        <Image src="/brand/mark-color.svg" alt="" width={28} height={28} className="size-7" />
        <span className="font-extrabold">Mesita</span>
      </Link>
      <nav aria-label={t("guest.nav.label")} className="flex items-center gap-1">
        {NAV_ITEMS.map(({ href, labelKey, tab }) => {
          const on = lit === tab;
          return (
            <Link
              key={href}
              href={href}
              aria-current={on ? "page" : undefined}
              className={cn(
                "flex h-10 items-center rounded-full px-4 text-[15px] whitespace-nowrap transition outline-none hover:bg-[#f2f2f0] hover:text-[#171717] focus-visible:ring-2 focus-visible:ring-[#171717]",
                on ? "bg-[#f2f2f0] font-semibold text-[#171717]" : "font-medium text-[#6b6b6b]",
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
