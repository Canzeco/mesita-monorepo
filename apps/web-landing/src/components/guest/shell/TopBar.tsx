"use client";

import Image from "next/image";
import Link from "next/link";
import { usePathname } from "next/navigation";
import type { ComponentType } from "react";
import { CirclePlus, Compass } from "lucide-react";
import { PhoneStore, PhoneYum } from "@/components/guest/icons/phone-apps";
import { useT } from "@/i18n/useT";
import { cn } from "@/lib/utils";
import { useLitTab } from "../use-lit-tab";
import { isAtRoute, routeHref } from "../routes";

// THE WIDE TOP MENU (MESITA-6886, Pato 2026-12-13: "don't include mini shit.
// use top menu"; then "Discover, Create, Consumer App, Business App. FOUR
// ITEMS", canvas F and G; it replaces the side
// menu of MESITA-6884). From md (768px) up, a 72px wine bar (MESITA-6891,
// Pato 2026-12-14: "make the menu wine color … only on web. keep it white on
// mobile": apps/mobile's bar stays white) across the
// window, sticky, Mesita and the four items together in the centre:
//
//     [M] Mesita   ◎ Discover   ⊕ Create   ☺ Consumer App   ⌂ Business App
//
// Plain links, no dropdowns and no sub-rows: Referrals lives inside the
// Create page. The page you are on is
// bold on a faint white pill, with a thicker icon. Below md the phone header and the bottom bar
// (the same four items, nav-items.ts) stay.
const ITEM =
  "flex h-11 items-center gap-2 rounded-full px-4 text-base whitespace-nowrap transition outline-none hover:bg-white/10 focus-visible:ring-2 focus-visible:ring-white";

function Item({ icon: Icon, label, href, on }: { icon: ComponentType<{ className?: string; strokeWidth?: number }>; label: string; href: string; on: boolean }) {
  return (
    <Link href={href} aria-current={on ? "page" : undefined} className={cn(ITEM, on ? "bg-white/15 font-bold text-white" : "font-normal text-white/85")}>
      <Icon className="size-[22px] shrink-0" strokeWidth={on ? 2.4 : 1.8} />
      {label}
    </Link>
  );
}

export function TopBar() {
  const t = useT();
  const lit = useLitTab();
  const pathname = usePathname() ?? "/";
  return (
    <header
      className="guest-web sticky top-0 z-40 hidden h-[72px] w-full shrink-0 items-center justify-center gap-6 bg-[#940543] px-8 text-white md:flex"
      data-guest-top-bar
    >
      <Link
        href={routeHref("home")}
        className="flex items-center gap-2.5 rounded-lg p-1 text-2xl text-white tracking-[-0.03em] outline-none focus-visible:ring-2 focus-visible:ring-white"
        data-home-wordmark
      >
        {/* The white M (MESITA-6755) straight on the wine bar (MESITA-6891). */}
        <Image src="/brand/mark-white.svg" alt="" width={32} height={32} className="size-8" />
        <span className="font-extrabold">Mesita</span>
      </Link>
      <nav aria-label={t("guest.nav.label")} className="flex items-center gap-1">
        <Item icon={Compass} label={t("guest.nav.discover")} href={routeHref("home")} on={lit === "home" || lit === "search"} />
        <Item icon={CirclePlus} label={t("guest.nav.create")} href={routeHref("create")} on={lit === "create"} />
        <Item icon={PhoneYum} label={t("guest.nav.consumerApp")} href={routeHref("app")} on={isAtRoute(pathname, routeHref("app"))} />
        <Item icon={PhoneStore} label={t("guest.nav.businessApp")} href={routeHref("business")} on={isAtRoute(pathname, routeHref("business"))} />
      </nav>
    </header>
  );
}
