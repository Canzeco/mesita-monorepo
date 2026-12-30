"use client";

import Image from "next/image";

import { useT } from "@/i18n/useT";

import { GET_APP_HREF } from "../routes";

// GET THE APP, PINNED UNDER A PLACE (MESITA-7399, Pato 2026-12-18: "at the
// bottom of here, add bar to Get App, when seeing profile place"): the wine
// Mesita tile, what the app does, a black Get the app. It sits under the
// scroller, never over it, so it hides nothing of the profile.
//
// FROM LG IT IS A GREY BOX at the foot of the wide window's left column
// (MESITA-8176), not a band across it.
//
// A PLAIN LINK, NOT next/link: a soft navigation keeps the @place slot, so
// the place pop-up would stay open over /consumer-app.
export function GetAppBar() {
  const t = useT();
  return (
    <div
      className="border-ds-separator bg-ds-paper flex shrink-0 items-center gap-3 border-t px-4 pt-3 pb-[max(0.75rem,env(safe-area-inset-bottom))] lg:rounded-ds-lg lg:bg-ds-fill lg:border-t-0 lg:py-3"
      data-get-app-bar
    >
      <span className="rounded-ds-md bg-ds-ink flex size-10 lg:hidden xl:flex shrink-0 items-center justify-center">
        <Image
          src="/brand/mark-white.svg"
          alt=""
          width={24}
          height={24}
          className="size-6"
        />
      </span>
      <p className="flex min-w-0 flex-1 flex-col">
        <span className="text-ds-ink truncate text-[15px] leading-5 font-bold">
          {t("guest.appBar.title")}
        </span>
        <span className="text-ds-muted text-[13px] leading-[18px]">
          {t("guest.appBar.line")}
        </span>
      </p>
      <a
        href={GET_APP_HREF}
        className="focus-visible:ring-primary bg-ds-ink text-ds-on-dark flex h-11 shrink-0 items-center rounded-full px-5 text-[15px] font-semibold whitespace-nowrap transition outline-none hover:opacity-90 focus-visible:ring-2 focus-visible:ring-offset-2"
      >
        {t("guest.appBar.get")}
      </a>
    </div>
  );
}
