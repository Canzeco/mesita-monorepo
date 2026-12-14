"use client";

import Image from "next/image";
import Link from "next/link";
import { usePathname } from "next/navigation";
import { Compass, Gift, CirclePlus, Smartphone, Store, type LucideIcon } from "lucide-react";
import { Yum } from "@/components/guest/icons/yum";
import { useT } from "@/i18n/useT";
import { cn } from "@/lib/utils";
import { openAppDialog } from "../app/open-app-dialogs";
import { useLitTab } from "../use-lit-tab";
import { isAtRoute, routeHref } from "../routes";

// THE WIDE SIDE MENU (MESITA-6673, Pato 2026-12-11: "make mesita web a
// lateral menu again. it looks far cleaner for web"; it replaces MESITA-6611's
// top bar). From md (768px) up, a 220px white column (MESITA-6682, Pato: the
// wine "gives me fatigue … keep the all white"; it was wine #940543)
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
// Discover (MESITA-6683: Home and Search merged), then Business, Referrals
// (the Referrals modal) and Get the app (the Get the app modal); Add a place
// left the menu in MESITA-6686 (it stays on /business).
// THE MENU SINCE MESITA-6706 (Pato 2026-12-11): two groups split by a gap,
// Create (/create, one big field that opens Add a place) · Discover, then
// Consumers (/app, the apps page) · Businesses (/business) · Referrals (the
// Referrals modal); a Get App button (the Get the app modal) at the foot.
// MESITA-6843 (Pato 2026-12-13): Discover · Create, then Consumer · Business
// · Referrals, singular, and the foot button reads App.
// The lit row is white with wine words. Below md the phone header and the
// bottom bar stay, and /business its own wrapping header.
const ITEM =
  "flex h-[52px] w-full items-center gap-4 rounded-[10px] px-3 text-base whitespace-nowrap text-[#141414] transition outline-none hover:bg-[#f5f5f5] focus-visible:ring-2 focus-visible:ring-[#141414]";
// INSTAGRAM'S FEEL (MESITA-6690, Pato: "the lateral menu must feel like the
// instagram lateral menu"): no filled pill; the page you are on is bold
// with a thicker, filled-in icon, the rest regular with thin icons.
const ITEM_ON = "font-bold";
const ITEM_OFF = "font-normal";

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
      <Icon className="h-[26px] w-[26px] shrink-0" strokeWidth={on ? 2.4 : 1.8} aria-hidden />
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
  const create = isAtRoute(pathname, routeHref("create"));
  const consumers = isAtRoute(pathname, routeHref("app"));
  return (
    <aside
      className="guest-web sticky top-0 hidden h-dvh w-[244px] shrink-0 flex-col border-r border-[#ebebeb] bg-white px-3 pt-7 pb-6 text-[#141414] md:flex"
      data-guest-top-bar
    >
      <Link
        href={routeHref("home")}
        className="flex w-fit items-center gap-2.5 rounded-lg p-1.5 text-2xl tracking-[-0.03em] outline-none focus-visible:ring-2 focus-visible:ring-[#141414]"
        data-home-wordmark
      >
        {/* The white M on the guest app's wine tile, the same tile as its app
            icon (MESITA-6755, Pato: "put mesita M logo inside a background"). */}
        <span className="flex size-9 items-center justify-center rounded-[10px] bg-[#940543]">
          <Image src="/brand/mark-white.svg" alt="" width={24} height={24} className="size-6" />
        </span>
        {/* The word stays (MESITA-6704, Pato: "keep the word mesita on top"). */}
        <span className="font-extrabold">Mesita</span>
      </Link>
      {/* The rows sit in the menu's middle (MESITA-6717), Discover first,
          then Create, a hairline, then the three pages (MESITA-6828). */}
      <nav aria-label={t("guest.nav.label")} className="flex flex-1 flex-col justify-center gap-1.5">
        {/* Create wears the AI sparkles (MESITA-6711, Pato: "use the icon for
            magic … like ai icon"). */}
        <Row icon={Compass} label={t("guest.nav.discover")} href={routeHref("home")} on={!business && !create && !consumers && (lit === "home" || lit === "search")} />
        <Row icon={CirclePlus} label={t("guest.nav.create")} href={routeHref("create")} on={create} />
        {/* A hairline splits what a guest does (Discover, Create) from the
            pages about Mesita (MESITA-6828, Pato 2026-12-13: Discover above
            Create, and the thin line). */}
        <hr aria-hidden className="mx-3 my-2 border-0 border-t border-[#ebebeb]" data-menu-divider />
        {/* A hungry smile for Consumer (MESITA-6874; a laughing face in MESITA-6865). */}
        <Row icon={Yum} label={t("guest.nav.consumer")} href={routeHref("app")} on={consumers} />
        <Row icon={Store} label={t("guest.nav.business")} href={routeHref("business")} on={business} />
        <Row icon={Gift} label={t("guest.nav.referrals")} href={routeHref("referrals")} on={isAtRoute(pathname, routeHref("referrals"))} />
      </nav>
      <button
        type="button"
        onClick={() => openAppDialog("app")}
        className="flex h-12 w-full items-center justify-center gap-2 rounded-full bg-[#141414] text-base font-bold text-white transition outline-none hover:opacity-90 focus-visible:ring-2 focus-visible:ring-[#141414] focus-visible:ring-offset-2"
        data-menu-get-app
      >
        <Smartphone className="h-5 w-5" strokeWidth={2.2} aria-hidden />
        {t("guest.nav.app")}
      </button>
      {/* Terms and Privacy left the Consumers page for here (MESITA-6804). */}
      <div className="-mb-3 flex justify-center gap-5">
        {(["terms", "privacy"] as const).map((page) => (
          <Link
            key={page}
            href={`/${page}`}
            className="flex min-h-11 items-center rounded text-[13px] text-[#666666] outline-none hover:text-[#141414] focus-visible:ring-2 focus-visible:ring-[#141414]"
          >
            {t(`guest.apps.${page}`)}
          </Link>
        ))}
      </div>
    </aside>
  );
}
