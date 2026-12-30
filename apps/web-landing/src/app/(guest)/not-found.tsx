"use client";

import Link from "next/link";

import { PhoneMesitaHeader } from "@/components/guest/BrandHeader";
import { WIDE_PAGE_H } from "@/components/guest/chrome";
import { routeHref } from "@/components/guest/routes";
import { useT } from "@/i18n/useT";
import { cn } from "@/lib/utils";

// THE GUEST WEB'S 404 (MESITA-8167), in the visitor's language: a city we do
// not list, and any other guest address with nothing behind it. One way on.
export default function GuestNotFound() {
  const t = useT();
  return (
    <div
      className={cn(
        "guest-web bg-ds-paper text-ds-ink flex h-dvh flex-col",
        WIDE_PAGE_H,
      )}
    >
      <PhoneMesitaHeader />
      <div className="flex flex-1 flex-col items-center justify-center gap-6 px-5 pb-16 text-center">
        <h1 className="text-[28px] leading-8 font-extrabold tracking-[-0.03em] text-balance">
          {t("guest.notFound.line")}
        </h1>
        <Link
          href={routeHref("discover")}
          className="bg-ds-tint text-ds-on-tint focus-visible:ring-ds-ink flex h-12 items-center rounded-full px-6 text-[15px] leading-5 font-bold outline-none focus-visible:ring-2 focus-visible:ring-offset-2"
        >
          {t("guest.notFound.guide")}
        </Link>
      </div>
    </div>
  );
}
