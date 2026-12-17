"use client";

import {
  ArrowUpRight,
  Banknote,
  Compass,
  Globe,
  type LucideIcon,
  MapPin,
  Phone,
  Tag,
} from "lucide-react";
import Image from "next/image";
import Link from "next/link";
import type { ReactNode } from "react";
import { BUSINESS_URL } from "@/components/landing/urls";
import { useT } from "@/i18n/useT";
import {
  APP_STORE_URL,
  BUSINESS_APP_STORE_URL,
  BUSINESS_PLAY_STORE_URL,
  PLAY_STORE_URL,
} from "@/lib/app-stores";
import { BUSINESS_APP_OPEN } from "@/lib/business-app-open";
import { MESITA_LINE_OPEN } from "@/lib/memo-open";
import { MESITA_LINE, MESITA_LINE_SHOWN } from "@/lib/mesita-line";
import { openAppDialog } from "./app/open-app-dialogs";
import { APP_URL, AppQr } from "./AppQr";

// THE APP PAGES (MESITA-6889, Pato 2026-12-14 picked "E, refined" on the
// canvas, then "image left, content right"): /app is the Consumer App, and
// /business the Business App. One layout, read like an app store listing.
//
// Phone: the photo fills the top with only the slogan on it, white; under
// it, on white, the app's name (the wine Mesita tile, "Mesita for …", where
// it runs), what it does and the black store buttons over a hairline, then
// the bottom bar. One screen that never scrolls ("make it not scrollable"):
// the photo gives up the room the rest needs.
// THE CANVAS OF 2026-12-14 04:45 (MESITA-6984, Pato: "instead of the
// headers, put Mesita for Businesses and download the app … same for Mesita
// for Consumers"): on a phone the wine header names the app and says how to
// get it, so the sheet drops its name row; what it does is rows split by
// hairlines (Consumers: three UVPs, "better just mention 3"); the store
// buttons carry an outbound arrow ("like external links").
// From md: two halves beside the side bar, the photo (a rounded card, the
// slogan on it) on the left, the name, the grid and big buttons on the
// right ("50% contents, and at the right the image", then swapped).
//
// A store button links its store once its address is set
// (lib/app-stores.ts); until then it opens the Get the app modal. Web is
// always business.mesita.ai. While the Business App is later (MESITA-7225)
// /business offers only the web, in its one button.

/** The title, all white (MESITA-6862); the catalogs may still star words,
 *  which drop here. */
export function Accent({ text }: { text: string }) {
  return <>{text.replaceAll("*", "")}</>;
}

export function AppleMark() {
  return (
    <svg aria-hidden viewBox="0 0 24 24" className="size-[18px] shrink-0 md:size-5" fill="currentColor">
      <path d="M16.37 12.6c-.02-2.2 1.8-3.27 1.88-3.32-1.03-1.5-2.62-1.7-3.18-1.73-1.35-.14-2.64.8-3.33.8-.69 0-1.74-.78-2.87-.76-1.47.02-2.83.86-3.59 2.18-1.53 2.66-.39 6.6 1.1 8.75.73 1.05 1.6 2.24 2.73 2.2 1.1-.05 1.51-.71 2.84-.71 1.32 0 1.7.71 2.86.69 1.18-.02 1.93-1.07 2.65-2.13.84-1.22 1.18-2.4 1.2-2.47-.03-.01-2.3-.88-2.33-3.5zM14.2 6.13c.6-.73 1.01-1.75.9-2.76-.87.03-1.92.58-2.54 1.31-.56.65-1.05 1.68-.92 2.68.97.07 1.96-.5 2.56-1.23z" />
    </svg>
  );
}

export function AndroidMark() {
  return (
    <svg aria-hidden viewBox="0 0 24 24" className="size-[18px] shrink-0 md:size-5" fill="currentColor">
      <path d="M17.6 9.48 19.44 6.3a.38.38 0 0 0-.66-.38l-1.86 3.22a11.4 11.4 0 0 0-9.84 0L5.22 5.92a.38.38 0 0 0-.66.38L6.4 9.48A10.8 10.8 0 0 0 1 18h22a10.8 10.8 0 0 0-5.4-8.52zM7 15.25a1.25 1.25 0 1 1 0-2.5 1.25 1.25 0 0 1 0 2.5zm10 0a1.25 1.25 0 1 1 0-2.5 1.25 1.25 0 0 1 0 2.5z" />
    </svg>
  );
}

/** THE PHONE'S HEADER ON AN APP PAGE (MESITA-6984): the wine band, the
 *  Mesita tile (a link to Discover), the app's name and how to download it.
 *  Below md only; from md the side bar and the name row take over. */
function AppHeader({ name, line }: { name: string; line: string }) {
  return (
    <header
      className="guest-web sticky top-0 z-40 flex h-16 shrink-0 items-center gap-3 bg-[#940543] px-5 text-white md:hidden"
      data-phone-mesita-header
    >
      <Link
        href="/"
        aria-label="Mesita"
        className="flex size-[38px] shrink-0 items-center justify-center rounded-[11px] bg-white/[0.18] outline-none focus-visible:ring-2 focus-visible:ring-white"
        data-home-wordmark
      >
        <Image src="/brand/mark-white.svg" alt="" width={24} height={24} className="size-6" />
      </Link>
      <div className="min-w-0">
        <p className="truncate text-xl leading-6 font-extrabold tracking-[-0.02em] text-white">{name}</p>
        <p className="truncate text-[12.5px] leading-[17px] text-white/[0.88]">{line}</p>
      </div>
    </header>
  );
}

// An outbound arrow on every store button (MESITA-6984); three in a row on a
// phone (Businesses) leave no room for it, so "Android" stays whole.
const OUT = (
  <ArrowUpRight
    aria-hidden
    className="size-[15px] shrink-0 opacity-70 [.three_&]:hidden md:size-[17px] md:[.three_&]:block"
    strokeWidth={2.4}
  />
);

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
      {OUT}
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

/** THE UNIVERSAL PHONE (MESITA-7209, Pato 2026-12-16: "leave big phone
 *  number"): Mesita Line, big, a tap calls it. The line books for anyone
 *  it can ring back (MESITA-7191), so no account is needed. The max-height classes
 *  on this page give it room on a small iPhone and a short laptop window, so
 *  the page still never scrolls. */
function UniversalPhone() {
  const t = useT();
  // Closed (MESITA-7217): the stores follow what the app does.
  if (!MESITA_LINE_OPEN) return null;
  return (
    <a
      href={`tel:${MESITA_LINE}`}
      className="mt-1 mb-2 flex flex-col items-center rounded-[18px] bg-[#fef2f4] px-3 py-2.5 text-center transition outline-none hover:opacity-90 focus-visible:ring-2 focus-visible:ring-[#940543] focus-visible:ring-offset-2 max-md:[@media(max-height:700px)]:py-1.5 md:m-0 md:rounded-[20px] md:p-5 md:[@media(max-height:860px)]:p-3"
      data-universal-phone
    >
      <span className="text-[13.5px] leading-[18px] font-bold md:text-[17px] md:leading-6">
        {t("guest.apps.listing.call.title")}
      </span>
      <span className="text-[34px] leading-[40px] font-extrabold tracking-[-0.03em] whitespace-nowrap text-[#940543] tabular-nums max-md:[@media(max-height:700px)]:text-[30px] max-md:[@media(max-height:700px)]:leading-[34px] md:text-[40px] md:leading-[50px] xl:text-[48px] xl:leading-[58px]">
        {MESITA_LINE_SHOWN}
      </span>
      <span className="text-[12.5px] leading-[17px] text-[#5c5c5c] md:text-[15px] md:leading-[22px]">
        {t("guest.apps.listing.call.line")}
      </span>
    </a>
  );
}

type Kind = "consumer" | "business";

const FEATURES: Record<Kind, { key: string; Icon: LucideIcon }[]> = {
  consumer: [
    { key: "find", Icon: Compass },
    { key: "book", Icon: Phone },
    { key: "save", Icon: Tag },
  ],
  business: [
    { key: "discovery", Icon: MapPin },
    { key: "prepaid", Icon: Banknote },
  ],
};

export function AppListing({ kind }: { kind: Kind }) {
  const t = useT();
  const consumer = kind === "consumer";
  // Both stores and the web, or the web alone (lib/business-app-open.ts).
  const stores = consumer || BUSINESS_APP_OPEN;
  const iphone = t("guest.apps.platform.iphone");
  const android = t("guest.apps.platform.android");
  return (
    <main
      className="guest-web flex h-[calc(100dvh-4.5rem-env(safe-area-inset-bottom))] flex-col overflow-hidden bg-white text-[#141414] md:grid lg:h-dvh md:overflow-y-auto md:grid-cols-2 md:gap-8 md:px-6 md:py-6 lg:gap-12 lg:px-10 xl:gap-16 xl:px-20 xl:py-8"
      {...{ [consumer ? "data-guest-app" : "data-guest-business"]: true }}
    >
      <AppHeader
        name={t(consumer ? "guest.apps.forConsumers" : "guest.apps.forBusinesses")}
        line={t(consumer ? "guest.apps.listing.consumerHeader" : stores ? "guest.apps.listing.businessHeader" : "guest.apps.listing.businessWeb")}
      />
      {/* THE PHOTO, the slogan on it and nothing else ("I like the idea of a
          clean image"): friends under the Cerro de la Silla, or a chef-owner
          in his busy restaurant. */}
      <section className="relative isolate flex min-h-0 flex-1 flex-col justify-end overflow-hidden bg-[#141414] px-5 pb-[46px] text-white md:rounded-[28px] md:p-10">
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
        <h1 className={`text-[44px] leading-[1] font-extrabold tracking-[-0.045em] text-balance md:text-[48px] lg:text-[56px] ${consumer ? "max-md:[@media(max-height:700px)]:text-[28px]" : ""}`}>
          <Accent text={t(consumer ? "guest.apps.consumerLine" : "guest.apps.businessLine")} />
        </h1>
      </section>

      {/* On a phone the white sheet rounds over the photo's foot (the canvas). */}
      <div className="relative z-10 -mt-[26px] flex shrink-0 flex-col rounded-t-[26px] bg-white px-5 pt-3 pb-3.5 md:mt-0 md:justify-center md:gap-5 lg:gap-7 md:[@media(max-height:860px)]:gap-4 md:rounded-none md:bg-transparent md:p-0">
        {/* THE APP'S NAME, from md only (a phone's header carries it,
            MESITA-6984): the wine Mesita tile, the name, where it runs. */}
        <div className="hidden items-center gap-4 md:flex">
          <span className="flex size-[52px] shrink-0 items-center justify-center rounded-[14px] bg-[#940543] md:size-16 md:rounded-[17px]">
            <Image src="/brand/mark-white.svg" alt="" width={30} height={30} className="size-[30px] md:size-9" />
          </span>
          <span className="flex min-w-0 flex-col gap-0.5">
            <span className="text-lg font-extrabold tracking-[-0.02em] md:text-[26px]">
              {t(consumer ? "guest.apps.forConsumers" : "guest.apps.forBusinesses")}
            </span>
            <span className="text-[13px] text-[#5d5d5d] md:text-[15px]">
              {t(consumer ? "guest.apps.listing.consumerFor" : stores ? "guest.apps.listing.businessFor" : "guest.apps.listing.businessWeb")}
            </span>
          </span>
        </div>

        {/* WHAT IT DOES: rows split by hairlines (MESITA-6984, the canvas;
            joined grey tiles since MESITA-6897 before it). */}
        <ul className="flex flex-col">
          {FEATURES[kind].map(({ key, Icon }, i) => (
            <li
              key={key}
              className={`flex gap-3 py-2.5 md:gap-4 md:py-4 md:[@media(max-height:860px)]:py-3 ${i ? "border-t border-[#ececea]" : ""}`}
            >
              <span className="flex size-9 shrink-0 items-center justify-center rounded-[11px] bg-[#fef2f4] text-[#940543] md:size-11 md:rounded-[13px]">
                <Icon aria-hidden className="size-[19px] md:size-[22px]" strokeWidth={2} />
              </span>
              <span className="flex min-w-0 flex-col">
                <span className="text-[15px] leading-5 font-bold md:text-[17px] md:leading-6">
                  {t(`guest.apps.listing.${key}.title`)}
                </span>
                <span className="text-[13.5px] leading-[19px] text-[#5c5c5c] md:text-[15px] md:leading-[22px]">
                  {t(`guest.apps.listing.${key}.line`)}
                </span>
              </span>
            </li>
          ))}
        </ul>

        {consumer ? <UniversalPhone /> : null}

        {/* THE STORES, over a hairline on a phone ("a line also dividing").
            Beside the side bar three do not fit one row until 2xl: Web takes
            its own. */}
        <div
          className={`mt-1.5 flex border-t border-[#ececea] pt-3.5 md:mt-0 md:gap-3 md:border-0 md:pt-0 ${consumer || !stores ? "gap-2" : "three gap-1.5 md:grid md:grid-cols-2 2xl:flex"}`}
        >
          {stores ? (
            <>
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
            </>
          ) : null}
          {consumer ? null : (
            <a href={BUSINESS_URL} className={`${BUTTON} md:col-span-2`}>
              <Globe aria-hidden className="size-[18px] shrink-0 md:size-5" strokeWidth={2.2} />
              <span className="truncate">{stores ? t("guest.apps.platform.web") : "business.mesita.ai"}</span>
              {OUT}
            </a>
          )}
        </div>

        {/* FROM MD ONLY ("in the web view, only in the web view, add qr"):
            the QR to this page and the scan line; no Terms or Privacy (MESITA-6915).
            A phone shows no QR, nor Consumers in a window too short for it. */}
        <div className={`hidden items-center gap-5 md:flex md:rounded-[20px] md:bg-[#f6f5f4] md:p-4 ${consumer ? "md:[@media(max-height:810px)]:hidden" : ""}`}>
          <AppQr
            size={96}
            value={consumer ? APP_URL : "https://mesita.ai/business"}
            className="shrink-0 rounded-[14px] border-[#ebebeb] p-2"
          />
          <p className="text-[15px] font-semibold">{t("guest.apps.scan")}</p>
        </div>
      </div>
    </main>
  );
}
