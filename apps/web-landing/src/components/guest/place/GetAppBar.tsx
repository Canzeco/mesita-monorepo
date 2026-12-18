"use client";

import Image from "next/image";

import { useT } from "@/i18n/useT";

import { routeHref } from "../routes";

// GET THE APP, PINNED UNDER A PLACE (MESITA-7399, Pato 2026-12-18: "at the
// bottom of here, add bar to Get App, when seeing profile place"): the wine
// Mesita tile, what the app does, a black Get the app. It sits under the
// scroller, never over it, so it hides nothing of the profile.
//
// A PLAIN LINK, NOT next/link: a soft navigation keeps the @place slot, so
// the place pop-up would stay open over /consumer-app.
export function GetAppBar() {
  const t = useT();
  return (
    <div
      className="flex shrink-0 items-center gap-3 border-t border-[#ebebeb] bg-white px-4 pt-3 pb-[max(0.75rem,env(safe-area-inset-bottom))]"
      data-get-app-bar
    >
      <span className="flex size-10 shrink-0 items-center justify-center rounded-[11px] bg-[var(--brand-pink-900)]">
        <Image src="/brand/mark-white.svg" alt="" width={24} height={24} className="size-6" />
      </span>
      <p className="flex min-w-0 flex-1 flex-col">
        <span className="truncate text-[15px] leading-5 font-bold text-[#171717]">{t("guest.appBar.title")}</span>
        <span className="truncate text-[13px] leading-[18px] text-[#5c5c5c]">{t("guest.appBar.line")}</span>
      </p>
      <a
        href={routeHref("consumerApp")}
        className="focus-visible:ring-primary flex h-11 shrink-0 items-center rounded-full bg-[#141414] px-5 text-[15px] font-semibold whitespace-nowrap text-white transition outline-none hover:opacity-90 focus-visible:ring-2 focus-visible:ring-offset-2"
      >
        {t("guest.appBar.get")}
      </a>
    </div>
  );
}
