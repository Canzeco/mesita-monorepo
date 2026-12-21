"use client";

import Image from "next/image";
import Link from "next/link";
import { useT } from "@/i18n/useT";
import { referralEarnCents, usdCents } from "@/lib/platform-prices";
import { PhoneMesitaHeader } from "../BrandHeader";
import { routeHref } from "../routes";

// THE REFERRALS PAGE (MESITA-7099, Pato 2026-12-15: "keep that clean"): Add's
// twin. One photo (a restaurant at dusk, its owner at the door), the title,
// who it is for, the money, three numbered steps that say the whole deal, one
// button. The money leads (MESITA-7113, Pato: "sell this better, like
// influencers … how much you can get for each place"): the title says the most
// one place earns, and three glass tiles say a place added, a place with
// Premier and ten of those, all worked out from the prices, never typed. The
// last line is for an owner: their place isn't on Mesita, add it. A guest
// gets their code and link only in the phone app, so the button says so and
// opens the Consumers page, where the app is.
const STEPS = ["share", "add", "earn"] as const;

const PREMIER_EARNS = referralEarnCents("premier_pro_cents");
const EARNS = [
  { key: "added", cents: referralEarnCents("place_create_cents") },
  { key: "premier", cents: PREMIER_EARNS },
  { key: "ten", cents: PREMIER_EARNS * 10 },
] as const;

export function ReferralsPage() {
  const t = useT();
  return (
    <div
      className="guest-web bg-ds-ink relative isolate flex min-h-[calc(100dvh-4.5rem-env(safe-area-inset-bottom))] w-full flex-col overflow-hidden md:justify-center lg:min-h-[calc(100dvh-4rem)]"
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
      <div className="text-ds-on-dark flex flex-1 flex-col justify-center gap-4 px-5 pt-[70px] pb-5 md:flex-none md:items-center md:gap-8 md:p-10 md:pt-24 lg:p-14">
        <div className="flex flex-col gap-3 md:items-center md:gap-4 md:text-center">
          <h1 className="text-[34px] leading-none font-extrabold tracking-[-0.045em] text-balance md:text-[56px] md:tracking-[-0.04em] lg:text-[56px] xl:text-[56px]">
            {t("guest.referralsPage.title", {
              amount: usdCents(PREMIER_EARNS),
            })}
          </h1>
          <p className="text-ds-on-dark/85 text-base leading-[1.4] text-pretty md:text-[17px] lg:text-xl">
            {t("guest.referralsPage.line")}
          </p>
        </div>
        <ul
          className="grid w-full grid-cols-3 gap-2 md:max-w-[640px] md:gap-3"
          data-referral-earns
        >
          {EARNS.map((e) => (
            <li
              key={e.key}
              className="rounded-ds-lg border-ds-paper/20 flex flex-col gap-1 border bg-black/35 px-3 py-3 backdrop-blur-md md:items-center md:px-4 md:py-5 md:text-center"
            >
              <span className="text-[22px] leading-none font-extrabold tracking-[-0.03em] tabular-nums md:text-[34px]">
                {usdCents(e.cents)}
              </span>
              <span className="text-ds-on-dark/85 text-[13px] leading-[1.3] md:text-[15px]">
                {t(`guest.referralsPage.earns.${e.key}`)}
              </span>
            </li>
          ))}
        </ul>
        <ol className="flex flex-col gap-3 md:gap-3">
          {STEPS.map((k, i) => (
            <li key={k} className="flex items-center gap-3">
              <span
                aria-hidden
                className="bg-ds-paper text-ds-ink flex size-6 shrink-0 items-center justify-center rounded-full text-[13px] font-extrabold md:size-7 md:text-[15px]/5"
              >
                {i + 1}
              </span>
              <span className="text-[17px] leading-6 font-semibold tracking-[-0.01em] md:text-[17px] lg:text-xl">
                {t(`guest.referralsPage.steps.${k}`)}
              </span>
            </li>
          ))}
        </ol>
        <Link
          href={routeHref("consumerApp")}
          className="bg-ds-tint text-ds-ink focus-visible:ring-ds-paper flex h-14 items-center justify-center rounded-full px-8 text-base font-bold transition outline-none hover:opacity-90 focus-visible:ring-2 active:scale-[0.98] md:text-[17px]/[22px]"
        >
          {t("guest.referralsPage.get")}
        </Link>
        <p className="text-ds-on-dark/85 text-center text-[15px] leading-6">
          {t("guest.addYours.ask")}{" "}
          <Link
            href={routeHref("add")}
            className="rounded-ds-xs text-ds-on-dark focus-visible:ring-ds-paper font-bold underline underline-offset-4 outline-none focus-visible:ring-2"
          >
            {t("guest.addYours.act")}
          </Link>
        </p>
      </div>
    </div>
  );
}
