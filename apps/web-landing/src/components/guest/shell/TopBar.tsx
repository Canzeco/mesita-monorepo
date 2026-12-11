"use client";

import Image from "next/image";
import Link from "next/link";
import { usePathname } from "next/navigation";
import { Download, Gift, House, Search, Store, SquarePlus, type LucideIcon } from "lucide-react";
import { useT } from "@/i18n/useT";
import { cn } from "@/lib/utils";
import { openAddPlace } from "../add/open-add-place";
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
// The white mark and "Mesita" link Home. MESITA-6681 (Pato: "use icons in
// home search and business. do this: Home Search / Business Referrals Add
// Place Get App"): every row has its icon, in two groups split by a gap:
// Home and Search, then Business, Referrals (the Referrals modal), Add a
// place (the Add a place modal) and Get the app (the Get the app modal).
// The lit row is white with wine words. Below md the phone header and the
// bottom bar stay, and /business its own wrapping header.
const ITEM =
  "flex h-11 w-full items-center gap-3 rounded-[10px] px-3.5 text-[15px] whitespace-nowrap transition outline-none focus-visible:ring-2 focus-visible:ring-white focus-visible:ring-offset-2 focus-visible:ring-offset-[var(--brand-pink-800)]";
const ITEM_ON = "bg-white font-bold text-[var(--brand-pink-800)]";
const ITEM_OFF = "font-semibold text-white hover:bg-white/15";

function Row({
  icon: Icon,
  label,
  on = false,
  href,
  onOpen,
}: {
  icon: LucideIcon;
  label: string;
  on?: boolean;
  href?: string;
  onOpen?: () => void;
}) {
  const inner = (
    <>
      <Icon className="h-5 w-5 shrink-0" strokeWidth={on ? 2.4 : 2} aria-hidden />
      <span className="truncate">{label}</span>
    </>
  );
  const className = cn(ITEM, on ? ITEM_ON : ITEM_OFF);
  if (href && !onOpen)
    return (
      <Link href={href} aria-current={on ? "page" : undefined} className={className}>
        {inner}
      </Link>
    );
  return (
    <button type="button" onClick={onOpen} className={className}>
      {inner}
    </button>
  );
}

export function TopBar() {
  const t = useT();
  const lit = useLitTab();
  const pathname = usePathname() ?? "/";
  const business = isAtRoute(pathname, routeHref("business"));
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
      <nav aria-label={t("guest.nav.label")} className="flex flex-col gap-6">
        <div className="flex flex-col gap-1">
          <Row icon={House} label={t("guest.nav.home")} href={routeHref("home")} on={!business && lit === "home"} />
          <Row icon={Search} label={t("guest.nav.search")} href={routeHref("search")} on={!business && lit === "search"} />
        </div>
        <div className="flex flex-col gap-1">
          <Row icon={Store} label={t("guest.nav.business")} href={routeHref("business")} on={business} />
          <Row icon={Gift} label={t("guest.nav.referrals")} onOpen={() => openAppDialog("referrals")} />
          <Row icon={SquarePlus} label={t("guest.nav.addAPlace")} onOpen={() => openAddPlace()} />
          <Row icon={Download} label={t("guest.nav.getApp")} onOpen={() => openAppDialog("app")} />
        </div>
      </nav>
    </aside>
  );
}
