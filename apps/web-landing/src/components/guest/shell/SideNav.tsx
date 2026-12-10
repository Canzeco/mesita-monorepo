"use client";

import Link from "next/link";
import { usePathname } from "next/navigation";
import { House, Plus, Search, Smartphone, Store, type LucideIcon } from "lucide-react";
import { useT } from "@/i18n/useT";
import { cn } from "@/lib/utils";
import { Wordmark } from "../BrandHeader";
import { openAddPlace } from "../add/open-add-place";
import { useLitTab } from "../use-lit-tab";
import { isAtRoute, routeHref } from "../routes";

/** The side menu's width; every fixed box that sits beside it reads it. */
export const SIDE_NAV_W = "15rem";

// THE SIDE MENU (MESITA-6563, Round 4 of the design canvas; Pato 2026-12-10:
// "BUILD THE DESIGN"): from md (768px) up, a dark column down the window's
// left, replacing the top band (MESITA-6480). The wordmark, then Home, Search,
// Add a place and Business (the landing, /about, with a storefront mark), each
// an icon and its word; Get the app is pinned at the foot. The lit item is a
// soft paper fill with the word in paper; the others are muted. Below md the
// phone header and the bottom bar stay.
const ITEM =
  "focus-visible:ring-primary flex h-11 w-full items-center gap-3 rounded-xl px-3 text-[15px] transition outline-none focus-visible:ring-2";
const ITEM_ON = "bg-white/12 text-white font-semibold";
const ITEM_OFF = "text-white/65 font-medium hover:bg-white/6 hover:text-white";

function NavLink({ href, Icon, label, on }: { href: string; Icon: LucideIcon; label: string; on: boolean }) {
  return (
    <Link href={href} aria-current={on ? "page" : undefined} className={cn(ITEM, on ? ITEM_ON : ITEM_OFF)}>
      <Icon className="h-5 w-5 shrink-0" strokeWidth={on ? 2.2 : 1.8} aria-hidden />
      {label}
    </Link>
  );
}

export function SideNav() {
  const t = useT();
  const lit = useLitTab();
  const pathname = usePathname() ?? "/";
  const business = isAtRoute(pathname, "/about");
  return (
    <aside
      className="guest-web guest-dark fixed inset-y-0 left-0 z-40 hidden w-60 flex-col bg-[#0a0a0a] px-3 pt-5 pb-4 md:flex"
      data-guest-side-nav
    >
      <div className="px-3 pb-6">
        <Wordmark />
      </div>
      <nav aria-label={t("guest.nav.label")} className="flex flex-col gap-1">
        <NavLink href={routeHref("home")} Icon={House} label={t("guest.nav.home")} on={lit === "home" && !business} />
        <NavLink href={routeHref("search")} Icon={Search} label={t("guest.nav.search")} on={lit === "search"} />
        <button type="button" onClick={() => openAddPlace()} className={cn(ITEM, ITEM_OFF)} data-side-add-place>
          <Plus className="h-5 w-5 shrink-0" strokeWidth={1.8} aria-hidden />
          {t("guest.nav.addPlace")}
        </button>
        <NavLink href={routeHref("about")} Icon={Store} label={t("guest.nav.business")} on={business} />
      </nav>
      <Link
        href={routeHref("app")}
        className="focus-visible:ring-primary mt-auto flex h-12 items-center justify-center gap-2 rounded-xl bg-white text-[15px] font-semibold text-[#0a0a0a] transition outline-none hover:opacity-90 focus-visible:ring-2 active:scale-[0.98]"
        data-get-app
      >
        <Smartphone className="h-[18px] w-[18px]" strokeWidth={2} aria-hidden />
        {t("guest.getApp.button")}
      </Link>
    </aside>
  );
}
