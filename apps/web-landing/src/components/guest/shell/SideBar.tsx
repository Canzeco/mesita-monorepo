"use client";

import Image from "next/image";
import Link from "next/link";
import { useT } from "@/i18n/useT";
import { cn } from "@/lib/utils";
import { NAV_ITEMS } from "../nav-items";
import { routeHref } from "../routes";
import { useLitTab } from "../use-lit-tab";

// THE WIDE SIDE BAR (MESITA-7100, Pato 2026-12-15: "when web, make the
// lateral bar again"). From lg (1024px) up, a wine column down the window's
// left, sticky, the window's height: Mesita at the top, then the phone bar's
// five items (nav-items.ts), in its order. The page you are on is bold on a
// faint white pill, with a thicker icon.
//
// Below lg the phone header and the bottom bar, never a narrow side bar
// (MESITA-7103, Pato 2026-12-15: "if the screen is narrow, bottom menu").
export function SideBar() {
  const t = useT();
  const lit = useLitTab();
  return (
    <aside
      className="guest-web sticky top-0 z-40 hidden h-dvh w-[232px] shrink-0 flex-col gap-8 overflow-y-auto bg-[#940543] px-3 py-6 text-white lg:flex"
      data-guest-side-bar
    >
      <Link
        href={routeHref("home")}
        className="flex items-center gap-2.5 rounded-lg px-3 py-1 text-2xl tracking-[-0.03em] text-white outline-none focus-visible:ring-2 focus-visible:ring-white"
        data-home-wordmark
      >
        <Image src="/brand/mark-white.svg" alt="" width={32} height={32} className="size-8" />
        <span className="font-extrabold">Mesita</span>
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
                "flex h-12 items-center gap-3.5 rounded-full px-4 text-base whitespace-nowrap transition outline-none hover:bg-white/10 focus-visible:ring-2 focus-visible:ring-white",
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
