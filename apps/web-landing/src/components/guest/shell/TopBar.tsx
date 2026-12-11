"use client";

import Link from "next/link";
import { usePathname } from "next/navigation";
import {
  House,
  Search,
  Smartphone,
  SquarePlus,
  Store,
  type LucideIcon,
} from "lucide-react";
import { useT } from "@/i18n/useT";
import { cn } from "@/lib/utils";
import { openAddPlace } from "../add/open-add-place";
import { openAppDialog } from "../app/open-app-dialogs";
import { Wordmark } from "../BrandHeader";
import { LocationPicker } from "../home/LocationPicker";
import { useLitTab } from "../use-lit-tab";
import { isAtRoute, routeHref } from "../routes";

// THE WIDE TOP BAR (MESITA-6611, Pato 2026-12-10: "no me gusta la barra
// lateral, lo vamos a hacer arriba"; it replaces MESITA-6563's 96px side
// menu). From md (768px) up, a 72px wine band (#940543, brand-pink-800;
// MESITA-6651, was hot pink, MESITA-6643, was ink) across the window's
// top, 40px in at the sides:
//
//   Mesita Beta  (Home) Search  Add a place  For business      (⌖ Monterrey ▾) [Get the app]
//
// The word "Mesita" with its Beta tag links Home. The items are 15px pills,
// the lit one white with wine words, the others white; Add a place opens
// the one Add a place dialog, For business opens /business (MESITA-6614).
// At the right the city select (Home's LocationPicker as a hairline pill:
// the city Home and Search look from) and Get the app, ink, to /app. Below
// xl the items drop their words for their icons (the word stays for a
// screen reader), and Get the app below lg, so the band never wraps. Below
// md the phone header and the bottom bar stay. Not sticky: Home and Search
// fill the window under it (WIDE_PAGE_H). /business hides it: that page
// draws its own pink menu header (MESITA-6638).
const ITEM =
  "flex h-10 shrink-0 items-center gap-2 rounded-full px-3 text-[15px] whitespace-nowrap transition outline-none focus-visible:ring-2 focus-visible:ring-white focus-visible:ring-offset-2 focus-visible:ring-offset-[var(--brand-pink-800)] xl:px-[18px]";
const ITEM_ON = "bg-white font-semibold text-[var(--brand-pink-800)]";
const ITEM_OFF =
  "font-semibold text-white/90 hover:bg-white/15 hover:text-white";
const ICON = "h-[18px] w-[18px] shrink-0 xl:hidden";
const WORD = "sr-only xl:not-sr-only";

function NavLink({
  href,
  Icon,
  label,
  on,
}: {
  href: string;
  Icon: LucideIcon;
  label: string;
  on: boolean;
}) {
  return (
    <Link
      href={href}
      aria-current={on ? "page" : undefined}
      className={cn(ITEM, on ? ITEM_ON : ITEM_OFF)}
    >
      <Icon className={ICON} strokeWidth={on ? 2.2 : 1.9} aria-hidden />
      <span className={WORD}>{label}</span>
    </Link>
  );
}

export function TopBar() {
  const t = useT();
  const lit = useLitTab();
  const pathname = usePathname() ?? "/";
  const business = isAtRoute(pathname, routeHref("business"));
  // /business draws its own pink menu header (MESITA-6638): one bar, not two.
  if (business) return null;
  return (
    <header
      className="guest-web guest-dark hidden h-18 shrink-0 items-center gap-6 bg-[var(--brand-pink-800)] px-6 text-white md:flex lg:gap-8 lg:px-10"
      data-guest-top-bar
    >
      <Wordmark className="text-[26px] text-white" />
      <nav
        aria-label={t("guest.nav.label")}
        className="flex min-w-0 items-center gap-1"
      >
        <NavLink
          href={routeHref("home")}
          Icon={House}
          label={t("guest.nav.home")}
          on={lit === "home"}
        />
        <NavLink
          href={routeHref("search")}
          Icon={Search}
          label={t("guest.nav.search")}
          on={lit === "search"}
        />
        <button
          type="button"
          onClick={() => openAddPlace()}
          className={cn(ITEM, ITEM_OFF)}
          data-top-add-place
        >
          <SquarePlus className={ICON} strokeWidth={1.9} aria-hidden />
          <span className={WORD}>{t("guest.nav.addAPlace")}</span>
        </button>
        <NavLink
          href={routeHref("business")}
          Icon={Store}
          label={t("guest.nav.business")}
          on={false}
        />
      </nav>
      <div className="ml-auto flex min-w-0 items-center gap-3">
        <div className="guest-web flex min-w-0">
          <LocationPicker bar />
        </div>
        <Link
          href={routeHref("app")}
          className="flex h-11 shrink-0 items-center gap-2 rounded-full bg-[#141414] px-3 text-[15px] font-bold text-white transition outline-none hover:opacity-90 focus-visible:ring-2 focus-visible:ring-white focus-visible:ring-offset-2 focus-visible:ring-offset-[var(--brand-pink-800)] active:scale-[0.98] lg:px-[18px]"
          // A plain click opens the Get the app modal (MESITA-6664); a
          // modified one still opens /app in a new tab.
          onClick={(e) => {
            if (e.metaKey || e.ctrlKey || e.shiftKey || e.altKey) return;
            e.preventDefault();
            openAppDialog("app");
          }}
          data-get-app
        >
          <Smartphone
            className="h-[18px] w-[18px] shrink-0"
            strokeWidth={2}
            aria-hidden
          />
          <span className="sr-only lg:not-sr-only">
            {t("guest.getApp.button")}
          </span>
        </Link>
      </div>
    </header>
  );
}
