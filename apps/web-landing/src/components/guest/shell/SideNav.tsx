"use client";

import Link from "next/link";
import { usePathname } from "next/navigation";
import { House, Search, Smartphone, SquarePlus, Store, type LucideIcon } from "lucide-react";
import { MesitaMark } from "@/components/brand/MesitaMark";
import { useT } from "@/i18n/useT";
import { cn } from "@/lib/utils";
import { openAddPlace } from "../add/open-add-place";
import { useLitTab } from "../use-lit-tab";
import { isAtRoute, routeHref } from "../routes";

/** The side menu's width; every fixed box that sits beside it reads it. */
export const SIDE_NAV_W = "6rem";

// THE SIDE MENU (MESITA-6563, rebuilt to the Round 4 board by MESITA-6573):
// from md (768px) up, a 96px ink (#171717) column down the window's left,
// items centred, 4px apart, 22px over and 18px under. The Mesita mark at the
// top (white, a link to Home, named "Mesita" for a screen reader), then Home,
// Search, Add and For business (/business, MESITA-6614), each an 80px box with a
// 22px icon over an 11px word; the lit item is white with ink words, the
// others grey (#d6d6d6). Get the app, green (--action-buy-credits) with ink
// words, is pinned at the foot. A word that does not fit wraps to two
// centred lines inside the same fixed-height box. The focus ring sits 2px
// off the box on the ink, so it shows on the white lit item too. Below md
// the phone header and the bottom bar stay.
const ITEM =
  "flex h-16 w-20 shrink-0 flex-col items-center justify-center gap-1 rounded-[14px] px-1 text-center text-[11px] leading-[1.15] font-semibold transition outline-none focus-visible:ring-2 focus-visible:ring-white focus-visible:ring-offset-2 focus-visible:ring-offset-[#171717]";
const ITEM_ON = "bg-white text-[#171717]";
const ITEM_OFF = "text-[#d6d6d6] hover:bg-white/10 hover:text-white";
const ICON = "h-[22px] w-[22px] shrink-0";
const WORD = "line-clamp-2 max-w-full break-words";

function NavLink({ href, Icon, label, on }: { href: string; Icon: LucideIcon; label: string; on: boolean }) {
  return (
    <Link href={href} aria-current={on ? "page" : undefined} className={cn(ITEM, on ? ITEM_ON : ITEM_OFF)}>
      <Icon className={ICON} strokeWidth={on ? 2.2 : 1.9} aria-hidden />
      <span className={WORD}>{label}</span>
    </Link>
  );
}

export function SideNav() {
  const t = useT();
  const lit = useLitTab();
  const pathname = usePathname() ?? "/";
  const business = isAtRoute(pathname, routeHref("business"));
  return (
    <aside
      className="guest-web guest-dark fixed inset-y-0 left-0 z-40 hidden w-24 flex-col items-center gap-1 bg-[#171717] px-0 pt-[22px] pb-[18px] md:flex"
      data-guest-side-nav
    >
      <Link
        href={routeHref("home")}
        aria-label="Mesita"
        className="mb-4 flex h-10 w-10 items-center justify-center rounded-xl text-white outline-none focus-visible:ring-2 focus-visible:ring-white"
        data-home-wordmark
      >
        <MesitaMark className="h-6 w-6" />
      </Link>
      <nav aria-label={t("guest.nav.label")} className="flex flex-col items-center gap-1">
        <NavLink href={routeHref("home")} Icon={House} label={t("guest.nav.home")} on={lit === "home" && !business} />
        <NavLink href={routeHref("search")} Icon={Search} label={t("guest.nav.search")} on={lit === "search"} />
        <button type="button" onClick={() => openAddPlace()} className={cn(ITEM, ITEM_OFF)} data-side-add-place>
          <SquarePlus className={ICON} strokeWidth={1.9} aria-hidden />
          <span className={WORD}>{t("guest.nav.addPlace")}</span>
        </button>
        <NavLink href={routeHref("business")} Icon={Store} label={t("guest.nav.business")} on={business} />
      </nav>
      <Link
        href={routeHref("app")}
        className={cn(
          ITEM,
          "mt-auto bg-[var(--action-buy-credits)] font-bold text-[var(--action-buy-credits-foreground)] hover:opacity-90 active:scale-[0.98]",
        )}
        data-get-app
      >
        <Smartphone className={ICON} strokeWidth={2} aria-hidden />
        <span className={WORD}>{t("guest.getApp.button")}</span>
      </Link>
    </aside>
  );
}
