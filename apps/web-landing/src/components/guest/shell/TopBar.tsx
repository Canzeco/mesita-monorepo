"use client";

import Image from "next/image";
import Link from "next/link";
import { usePathname } from "next/navigation";
import { useEffect, useRef, useState } from "react";
import { ChevronDown, Compass, Smartphone, Store } from "lucide-react";
import { Yum } from "@/components/guest/icons/yum";
import { useT } from "@/i18n/useT";
import { cn } from "@/lib/utils";
import { useLitTab } from "../use-lit-tab";
import { isAtRoute, routeHref } from "../routes";

// THE WIDE TOP MENU (MESITA-6879, Pato 2026-12-13: "for the web app better
// just Mesita (Discover) (Get App), better a top menu"; it replaces the side
// menu of MESITA-6673…6877). From md (768px) up, a 72px white bar across the
// window, sticky:
//
//            [M] Mesita   ◎ Discover   ▯ Get App ▾      (centred, MESITA-6881)
//                                        ├ Mesita for Consumers
//                                        └ Mesita for Business
//
// The tile and word link Discover. Get App opens a small menu with the two
// apps' pages, /app and /business. Create and Referrals left the wide menu
// (their pages stay; the phone's bottom bar keeps all four). Below md the
// phone header and the bottom bar stay.
export function TopBar() {
  const t = useT();
  const lit = useLitTab();
  const pathname = usePathname() ?? "/";
  const consumers = isAtRoute(pathname, routeHref("app"));
  const business = isAtRoute(pathname, routeHref("business"));
  const discover = lit === "home" || lit === "search";
  const [open, setOpen] = useState(false);
  const box = useRef<HTMLDivElement>(null);

  // The Get App menu closes on a click outside it and on Escape.
  useEffect(() => {
    if (!open) return;
    const away = (event: PointerEvent) => {
      if (!box.current?.contains(event.target as Node)) setOpen(false);
    };
    const key = (event: KeyboardEvent) => {
      if (event.key === "Escape") setOpen(false);
    };
    document.addEventListener("pointerdown", away);
    document.addEventListener("keydown", key);
    return () => {
      document.removeEventListener("pointerdown", away);
      document.removeEventListener("keydown", key);
    };
  }, [open]);

  const apps = [
    {
      href: routeHref("app"),
      Icon: Yum,
      tile: "bg-[#940543]",
      title: t("guest.apps.forConsumers"),
      line: t("guest.apps.consumerLine"),
      on: consumers,
    },
    {
      href: routeHref("business"),
      Icon: Store,
      tile: "bg-[#2563eb]",
      title: t("guest.apps.forBusinesses"),
      line: t("guest.apps.businessLine"),
      on: business,
    },
  ];

  return (
    <header
      className="guest-web sticky top-0 z-40 hidden h-[72px] w-full shrink-0 items-center justify-center gap-6 border-b border-[#d4d4d4] bg-white px-8 text-[#141414] md:flex"
      data-guest-top-bar
    >
      <Link
        href={routeHref("home")}
        className="flex items-center gap-2.5 rounded-lg p-1 text-2xl tracking-[-0.03em] outline-none focus-visible:ring-2 focus-visible:ring-[#141414]"
        data-home-wordmark
      >
        {/* The white M on the guest app's wine tile (MESITA-6755). */}
        <span className="flex size-9 items-center justify-center rounded-[10px] bg-[#940543]">
          <Image src="/brand/mark-white.svg" alt="" width={24} height={24} className="size-6" />
        </span>
        <span className="font-extrabold">Mesita</span>
      </Link>
      <nav aria-label={t("guest.nav.label")} className="flex items-center gap-2">
        <Link
          href={routeHref("home")}
          aria-current={discover ? "page" : undefined}
          className={cn(
            "flex h-11 items-center gap-2 rounded-full px-4 text-base transition outline-none hover:bg-[#f5f5f5] focus-visible:ring-2 focus-visible:ring-[#141414]",
            discover ? "font-bold" : "font-normal",
          )}
        >
          <Compass className="size-[22px]" strokeWidth={discover ? 2.4 : 1.8} aria-hidden />
          {t("guest.nav.discover")}
        </Link>
        <div ref={box} className="relative" data-menu-get-app>
          {/* A plain item like Discover, no black pill (MESITA-6881, Pato:
              "get app must not be black special button"). */}
          <button
            type="button"
            aria-expanded={open}
            aria-haspopup="true"
            onClick={() => setOpen((v) => !v)}
            className={cn(
              "flex h-11 items-center gap-2 rounded-full px-4 text-base transition outline-none hover:bg-[#f5f5f5] focus-visible:ring-2 focus-visible:ring-[#141414]",
              consumers || business ? "font-bold" : "font-normal",
            )}
          >
            <Smartphone className="size-[22px]" strokeWidth={consumers || business ? 2.4 : 1.8} aria-hidden />
            {t("guest.nav.getApp")}
            <ChevronDown className={cn("size-4 transition", open && "rotate-180")} strokeWidth={2.4} aria-hidden />
          </button>
          {open ? (
            <div className="absolute top-[54px] left-1/2 flex w-[340px] -translate-x-1/2 flex-col gap-1 rounded-2xl border border-[#ebebeb] bg-white p-2 shadow-[0_12px_32px_rgba(0,0,0,0.12)]">
              {apps.map(({ href, Icon, tile, title, line, on }) => (
                <Link
                  key={href}
                  href={href}
                  onClick={() => setOpen(false)}
                  aria-current={on ? "page" : undefined}
                  className={cn(
                    "flex items-center gap-3.5 rounded-xl p-3 transition outline-none hover:bg-[#f5f5f5] focus-visible:ring-2 focus-visible:ring-[#141414]",
                    on && "bg-[#f5f5f5]",
                  )}
                >
                  <span className={cn("flex size-11 shrink-0 items-center justify-center rounded-xl text-white", tile)}>
                    <Icon className="size-6" strokeWidth={2} aria-hidden />
                  </span>
                  <span className="flex min-w-0 flex-col gap-0.5">
                    <span className="text-base font-bold">{title}</span>
                    <span className="text-sm text-[#5c5c5c]">{line}</span>
                  </span>
                </Link>
              ))}
              {/* Terms and Privacy, small, under the two apps (they sat at
                  the side menu's foot, MESITA-6804). */}
              <div className="flex justify-center gap-5 pt-1">
                {(["terms", "privacy"] as const).map((page) => (
                  <Link
                    key={page}
                    href={`/${page}`}
                    onClick={() => setOpen(false)}
                    className="flex min-h-11 items-center rounded text-[13px] text-[#666666] outline-none hover:text-[#141414] focus-visible:ring-2 focus-visible:ring-[#141414]"
                  >
                    {t(`guest.apps.${page}`)}
                  </Link>
                ))}
              </div>
            </div>
          ) : null}
        </div>
      </nav>
    </header>
  );
}
