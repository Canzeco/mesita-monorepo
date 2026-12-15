"use client";

import Image from "next/image";
import Link from "next/link";
import { useT } from "@/i18n/useT";
import { PhoneMesitaHeader } from "../BrandHeader";
import { routeHref } from "../routes";

// THE REFERRALS PAGE (MESITA-7099, Pato 2026-12-15: "keep that clean"): Add's
// twin. One photo (a restaurant at dusk, its owner at the door), the title,
// three numbered steps that say the whole deal, one button. The web signs no
// one in and makes no codes, so the button opens the Consumers page, where
// the app is.
const STEPS = ["share", "add", "earn"] as const;

export function ReferralsPage() {
  const t = useT();
  return (
    <div
      className="guest-web relative isolate flex min-h-[calc(100dvh-4.5rem-env(safe-area-inset-bottom))] w-full flex-col overflow-hidden bg-[#141414] md:min-h-[calc(100dvh-72px)] md:justify-center"
      data-guest-referrals
    >
      <Image
        src="/guest/referrals.webp"
        alt=""
        fill
        priority
        sizes="100vw"
        className="-z-20 object-cover object-[50%_40%]"
      />
      {/* Add's own shade: darkest behind the words. */}
      <div
        aria-hidden
        className="absolute inset-0 -z-10 bg-[linear-gradient(to_bottom,rgba(10,10,20,0.35),rgba(10,10,20,0.65)_38%,rgba(10,10,20,0.65)_68%,rgba(10,10,20,0.4))] md:bg-[radial-gradient(ellipse_at_center,rgba(0,0,0,0.76),rgba(0,0,0,0.42)_70%)]"
      />
      <PhoneMesitaHeader className="absolute inset-x-0 top-0" />
      {/* White lives here, not on the root: .guest-web sets ink on its own
          element and wins there. */}
      <div className="flex flex-1 flex-col justify-center gap-[18px] px-5 pt-[70px] pb-6 text-white md:flex-none md:items-center md:gap-7 md:p-10 lg:p-14">
        <h1 className="text-[44px] leading-[0.98] font-extrabold tracking-[-0.045em] text-balance md:text-center md:text-[52px] md:leading-none md:tracking-[-0.04em] lg:text-[72px] xl:text-[80px]">
          {t("guest.referralsPage.title")}
        </h1>
        <ol className="flex flex-col gap-2.5 md:gap-3">
          {STEPS.map((k, i) => (
            <li key={k} className="flex items-center gap-3">
              <span
                aria-hidden
                className="flex size-6 shrink-0 items-center justify-center rounded-full bg-white text-[13px] font-extrabold text-[#940543] md:size-7 md:text-sm"
              >
                {i + 1}
              </span>
              <span className="text-[17px] leading-6 font-semibold tracking-[-0.01em] md:text-lg lg:text-xl">
                {t(`guest.referralsPage.steps.${k}`)}
              </span>
            </li>
          ))}
        </ol>
        <div className="mt-1.5 flex flex-col gap-3 md:mt-2 md:items-center">
          <Link
            href={routeHref("app")}
            className="flex h-14 items-center justify-center rounded-full bg-[#940543] px-8 text-base font-bold text-white transition outline-none hover:opacity-90 focus-visible:ring-2 focus-visible:ring-white active:scale-[0.98] md:text-lg"
          >
            {t("guest.referralsPage.get")}
          </Link>
          <p className="text-center text-sm text-white/80">{t("guest.referralsPage.where")}</p>
        </div>
      </div>
    </div>
  );
}
