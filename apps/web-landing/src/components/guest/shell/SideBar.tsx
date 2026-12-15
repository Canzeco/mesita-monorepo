"use client";

import Image from "next/image";
import Link from "next/link";
import { useT } from "@/i18n/useT";
import { cn } from "@/lib/utils";
import { NAV_ITEMS } from "../nav-items";
import { routeHref } from "../routes";
import { useLitTab } from "../use-lit-tab";

// THE WIDE SIDE BAR (MESITA-7100, Pato 2026-12-15: "when web, make the
// lateral bar again"). From md (768px) up, a wine column down the window's
// left, sticky, the window's height: Mesita at the top, then the phone bar's
// five items (nav-items.ts), in its order. The page you are on is bold on a
// faint white pill, with a thicker icon.
//
// From md to lg it is an 88px rail, the icon over a small word, so Discover's
// map keeps its room on a tablet; from lg (1024px) it is 232px, the icon
// beside the word. Below md the phone header and the bottom bar stay.
export function SideBar() {
  const t = useT();
  const lit = useLitTab();
  return (
    <aside
      className="guest-web sticky top-0 z-40 hidden h-dvh w-[88px] shrink-0 flex-col gap-6 overflow-y-auto bg-[#940543] px-2 py-5 text-white md:flex lg:w-[232px] lg:gap-8 lg:px-3 lg:py-6"
      data-guest-side-bar
    >
      <Link
        href={routeHref("home")}
        aria-label="Mesita"
        className="flex items-center justify-center gap-2.5 rounded-lg p-1 text-2xl tracking-[-0.03em] text-white outline-none focus-visible:ring-2 focus-visible:ring-white lg:justify-start lg:px-3"
        data-home-wordmark
      >
        <Image src="/brand/mark-white.svg" alt="" width={32} height={32} className="size-8" />
        <span className="hidden font-extrabold lg:inline">Mesita</span>
      </Link>
      <nav aria-label={t("guest.nav.label")} className="flex flex-col gap-1.5">
        {NAV_ITEMS.map(({ href, Icon, labelKey, tab }) => {
          // A place opened over the map lights `search`, which is Discover.
          const on = lit === tab || (tab === "home" && lit === "search");
          return (
            <Link
              key={href}
              href={href}
              aria-current={on ? "page" : undefined}
              className={cn(
                "flex flex-col items-center gap-1 rounded-2xl px-1 py-2.5 text-xs whitespace-nowrap transition outline-none hover:bg-white/10 focus-visible:ring-2 focus-visible:ring-white lg:h-12 lg:flex-row lg:gap-3.5 lg:rounded-full lg:px-4 lg:py-0 lg:text-base",
                on ? "bg-white/15 font-bold text-white" : "font-normal text-white/85",
              )}
            >
              <Icon className="size-6 shrink-0" strokeWidth={on ? 2.4 : 1.8} />
              {t(labelKey)}
            </Link>
          );
        })}
      </nav>
    </aside>
  );
}
