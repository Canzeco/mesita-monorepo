"use client";

import {
  Banknote,
  ChevronRight,
  Compass,
  Gift,
  Globe,
  type LucideIcon,
  MapPin,
  Phone,
  Plus,
  Tag,
} from "lucide-react";
import Image from "next/image";
import Link from "next/link";
import type { ReactNode } from "react";
import { useT } from "@/i18n/useT";
import {
  APP_STORE_URL,
  BUSINESS_APP_STORE_URL,
  BUSINESS_PLAY_STORE_URL,
  PLAY_STORE_URL,
} from "@/lib/app-stores";
import { openAppDialog } from "./app/open-app-dialogs";
import { APP_URL, AppQr } from "./AppQr";

// THE APP PAGES (MESITA-6889, Pato 2026-12-14 picked "E, refined" on the
// canvas, then "image left, content right"): /app is the Consumer App, and
// /business the Business App. One layout, read like an app store listing.
//
// Phone: the photo fills the top with only the slogan on it, white; under
// it, on white, the app's name (the wine Mesita tile, "Mesita for …", where
// it runs), what it does in a hairline grid (2×2 for consumers, two side by
// side for business) and the black store buttons over a hairline, then the
// bottom bar. One screen that never scrolls ("make it not scrollable"):
// the photo gives up the room the rest needs. No Mesita header ("remove the header").
// From md: two halves under the top menu, the photo (a rounded card, the
// slogan on it) on the left, the name, the grid and big buttons on the
// right ("50% contents, and at the right the image", then swapped).
//
// A store button links its store once its address is set
// (lib/app-stores.ts); until then it opens the Get the app modal. Web is
// always business.mesita.ai.

const BUSINESS_WEB = "https://business.mesita.ai";

/** The title, all white (MESITA-6862); the catalogs may still star words,
 *  which drop here. */
export function Accent({ text }: { text: string }) {
  return <>{text.replaceAll("*", "")}</>;
}

function AppleMark() {
  return (
    <svg aria-hidden viewBox="0 0 24 24" className="size-[18px] shrink-0 md:size-5" fill="currentColor">
      <path d="M16.37 12.6c-.02-2.2 1.8-3.27 1.88-3.32-1.03-1.5-2.62-1.7-3.18-1.73-1.35-.14-2.64.8-3.33.8-.69 0-1.74-.78-2.87-.76-1.47.02-2.83.86-3.59 2.18-1.53 2.66-.39 6.6 1.1 8.75.73 1.05 1.6 2.24 2.73 2.2 1.1-.05 1.51-.71 2.84-.71 1.32 0 1.7.71 2.86.69 1.18-.02 1.93-1.07 2.65-2.13.84-1.22 1.18-2.4 1.2-2.47-.03-.01-2.3-.88-2.33-3.5zM14.2 6.13c.6-.73 1.01-1.75.9-2.76-.87.03-1.92.58-2.54 1.31-.56.65-1.05 1.68-.92 2.68.97.07 1.96-.5 2.56-1.23z" />
    </svg>
  );
}

function AndroidMark() {
  return (
    <svg aria-hidden viewBox="0 0 24 24" className="size-[18px] shrink-0 md:size-5" fill="currentColor">
      <path d="M17.6 9.48 19.44 6.3a.38.38 0 0 0-.66-.38l-1.86 3.22a11.4 11.4 0 0 0-9.84 0L5.22 5.92a.38.38 0 0 0-.66.38L6.4 9.48A10.8 10.8 0 0 0 1 18h22a10.8 10.8 0 0 0-5.4-8.52zM7 15.25a1.25 1.25 0 1 1 0-2.5 1.25 1.25 0 0 1 0 2.5zm10 0a1.25 1.25 0 1 1 0-2.5 1.25 1.25 0 0 1 0 2.5z" />
    </svg>
  );
}

// Black, white words; 58px with larger words from md ("the buttons to
// small"). Three on a phone (Business) take 15px words and tighter gaps,
// so "Android" fits at 375px (MESITA-6893).
const BUTTON =
  "flex h-12 min-w-0 flex-1 cursor-pointer items-center justify-center gap-1.5 rounded-full bg-[#141414] px-2 shadow-[0_2px_8px_rgba(0,0,0,0.18)] text-base font-bold whitespace-nowrap text-white transition outline-none hover:opacity-90 [.three_&]:text-[15px] md:[.three_&]:text-lg active:scale-[0.98] focus-visible:ring-2 focus-visible:ring-[#141414] focus-visible:ring-offset-2 md:h-[58px] md:text-lg";

function Store({ href, icon, label }: { href: string | null; icon: ReactNode; label: string }) {
  const inner = (
    <>
      {icon}
      <span className="truncate">{label}</span>
    </>
  );
  return href ? (
    <a href={href} className={BUTTON} data-store-button>
      {inner}
    </a>
  ) : (
    <button type="button" onClick={() => openAppDialog("app")} className={BUTTON} data-store-button>
      {inner}
    </button>
  );
}

type Kind = "consumer" | "business";

const FEATURES: Record<Kind, { key: string; Icon: LucideIcon }[]> = {
  consumer: [
    { key: "find", Icon: Compass },
    { key: "book", Icon: Phone },
    { key: "save", Icon: Tag },
    { key: "gift", Icon: Gift },
  ],
  business: [
    { key: "discovery", Icon: MapPin },
    { key: "prepaid", Icon: Banknote },
  ],
};

export function AppListing({ kind }: { kind: Kind }) {
  const t = useT();
  const consumer = kind === "consumer";
  const iphone = t("guest.apps.platform.iphone");
  const android = t("guest.apps.platform.android");
  return (
    <main
      className="guest-web flex h-[calc(100dvh-4.5rem-env(safe-area-inset-bottom))] flex-col overflow-hidden bg-white text-[#141414] md:grid md:h-[calc(100dvh-72px)] md:grid-cols-2 md:gap-12 md:px-10 md:py-8 lg:gap-16 lg:px-20"
      {...{ [consumer ? "data-guest-app" : "data-guest-business"]: true }}
    >
      {/* THE PHOTO, the slogan on it and nothing else ("I like the idea of a
          clean image"): friends under the Cerro de la Silla, or a chef-owner
          in his busy restaurant. */}
      <section className="relative isolate flex min-h-0 flex-1 flex-col justify-end overflow-hidden bg-[#141414] px-5 pb-5 text-white md:rounded-[28px] md:p-10">
        <Image
          src={consumer ? "/guest/app-consumer.webp" : "/guest/app-business.webp"}
          alt=""
          fill
          priority
          sizes="(min-width: 768px) 50vw, 100vw"
          className={`-z-20 object-cover ${consumer ? "object-[52%_45%]" : "object-[64%_20%]"}`}
        />
        <div
          aria-hidden
          className="absolute inset-0 -z-10 bg-[linear-gradient(to_top,rgba(0,0,0,0.72),rgba(0,0,0,0)_55%)]"
        />
        <h1 className="text-[44px] leading-[1] font-extrabold tracking-[-0.045em] text-balance md:text-[48px] lg:text-[56px]">
          <Accent text={t(consumer ? "guest.apps.consumerLine" : "guest.apps.businessLine")} />
        </h1>
      </section>

      <div className="flex shrink-0 flex-col px-5 pt-4 pb-4 md:justify-center md:gap-7 md:p-0">
        {/* THE APP'S NAME: the wine Mesita tile, the name, where it runs. */}
        <div className="flex items-center gap-3 pb-3 md:gap-4 md:pb-0">
          <span className="flex size-[52px] shrink-0 items-center justify-center rounded-[14px] bg-[#940543] md:size-16 md:rounded-[17px]">
            <Image src="/brand/mark-white.svg" alt="" width={30} height={30} className="size-[30px] md:size-9" />
          </span>
          <span className="flex min-w-0 flex-col gap-0.5">
            <span className="text-lg font-extrabold tracking-[-0.02em] md:text-[26px]">
              {t(consumer ? "guest.apps.forConsumers" : "guest.apps.forBusinesses")}
            </span>
            <span className="text-[13px] text-[#5d5d5d] md:text-[15px]">
              {t(consumer ? "guest.apps.listing.consumerFor" : "guest.apps.listing.businessFor")}
            </span>
          </span>
        </div>

        {/* WHAT IT DOES: a hairline grid, two columns, on a phone. From md,
            grey tiles joined by thin white seams (MESITA-6897, Pato picked B:
            "put uvps inside joined boxes"). */}
        <ul className="grid grid-cols-2 gap-x-[18px] border-t border-[#ebebeb] md:gap-[3px] md:overflow-hidden md:rounded-[22px] md:border-0">
          {FEATURES[kind].map(({ key, Icon }) => (
            <li key={key} className="flex flex-col gap-1 py-3 md:gap-3 md:bg-[#f6f5f4] md:p-[22px]">
              <span className="flex items-start gap-1.5 text-sm leading-tight font-bold md:items-center md:gap-3 md:text-[17px]">
                <span className="mt-px shrink-0 text-[#940543] md:mt-0 md:flex md:size-9 md:items-center md:justify-center md:rounded-[10px] md:bg-white">
                  <Icon aria-hidden className="size-4 md:size-[19px]" strokeWidth={2} />
                </span>
                {t(`guest.apps.listing.${key}.title`)}
              </span>
              <span className="text-[12.5px] leading-snug text-[#5d5d5d] md:text-[15px]">
                {t(`guest.apps.listing.${key}.line`)}
              </span>
            </li>
          ))}
        </ul>

        {/* THE STORES, over a hairline on a phone ("a line also dividing"). */}
        <div className={`flex border-t border-[#ebebeb] pt-3.5 md:gap-3 md:border-0 md:pt-0 ${consumer ? "gap-2" : "three gap-1.5"}`}>
          <Store
            href={consumer ? APP_STORE_URL : BUSINESS_APP_STORE_URL}
            icon={<AppleMark />}
            label={iphone}
          />
          <Store
            href={consumer ? PLAY_STORE_URL : BUSINESS_PLAY_STORE_URL}
            icon={<AndroidMark />}
            label={android}
          />
          {consumer ? null : (
            <a href={BUSINESS_WEB} className={BUTTON}>
              <Globe aria-hidden className="size-[18px] shrink-0 md:size-5" strokeWidth={2.2} />
              <span className="truncate">{t("guest.apps.platform.web")}</span>
            </a>
          )}
        </div>

        {/* Business only ("add a shortcut to add to mesita"): a place not
            on Mesita yet goes straight to /add (MESITA-6896). */}
        {consumer ? null : (
          <Link
            href="/add"
            data-business-add
            className="mt-3 flex items-center gap-3 rounded-2xl bg-[#940543]/[0.07] px-3.5 py-3 outline-none transition hover:bg-[#940543]/[0.12] focus-visible:ring-2 focus-visible:ring-[#940543] md:mt-0 md:px-5 md:py-4"
          >
            <span className="flex size-10 shrink-0 items-center justify-center rounded-full bg-[#940543] text-white md:size-11">
              <Plus aria-hidden className="size-5" strokeWidth={2.4} />
            </span>
            <span className="flex min-w-0 flex-1 flex-col">
              <span className="text-[15px] font-bold md:text-base">
                {t("guest.apps.listing.addTitle")}
              </span>
              <span className="text-[13px] leading-snug text-[#5c5c5c] md:text-sm">
                {t("guest.apps.listing.addLine")}
              </span>
            </span>
            <ChevronRight aria-hidden className="size-5 shrink-0 text-[#940543]" strokeWidth={2.4} />
          </Link>
        )}

        {/* FROM MD ONLY ("in the web view, only in the web view, add qr"):
            the QR to this page, the scan line, Terms and Privacy beside it.
            A phone shows neither ("in narrow view, don't mention terms"). */}
        <div className="hidden items-center gap-5 md:flex md:rounded-[20px] md:bg-[#f6f5f4] md:p-4">
          <AppQr
            size={96}
            value={consumer ? APP_URL : "https://mesita.ai/business"}
            className="shrink-0 rounded-[14px] border-[#ebebeb] p-2"
          />
          <div className="flex flex-col gap-1">
            <p className="text-[15px] font-semibold">{t("guest.apps.scan")}</p>
            <nav aria-label={t("guest.apps.mesita")} className="flex gap-5">
              {(["terms", "privacy"] as const).map((page) => (
                <Link
                  key={page}
                  href={`/${page}`}
                  className="flex min-h-8 items-center text-[13px] text-[#666666] outline-none hover:text-[#141414] focus-visible:ring-2 focus-visible:ring-[#141414]"
                >
                  {t(`guest.apps.${page}`)}
                </Link>
              ))}
            </nav>
          </div>
        </div>
      </div>
    </main>
  );
}
