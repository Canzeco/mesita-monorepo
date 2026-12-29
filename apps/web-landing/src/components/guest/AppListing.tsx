"use client";

import {
  ArrowUpRight,
  Banknote,
  Compass,
  Globe,
  HandCoins,
  type LucideIcon,
  MapPin,
  Phone,
  Stamp,
  Store as Shop,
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
import { mxn, pct, VOUCHERS } from "@/lib/credit-terms";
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
// From md: two halves under the top bar, the photo (a rounded card, the
// slogan on it) on the left, the name, the grid and big buttons on the
// right ("50% contents, and at the right the image", then swapped).
//
// DESIGN D (MESITA-7457, Pato 2026-12-18 on design B, live for an hour: "I
// don't like the text said, generate better options, also the layout", then
// "Build D" on the canvas), from md only: the photo carries no words; the
// right half is the slogan as a big headline, each point as its product's name
// in big type (MESITA-7459; one word, Find, Book, Save, for an hour before)
// and one short sentence beside it, between hairlines,
// then the buttons with a small QR beside them. No label row, no line under
// the headline. Each point keeps its pink icon tile (MESITA-7458). A phone keeps its sheet, its icons, the
// products' names and its short lines.
//
// A store button links its store once its address is set
// (lib/app-stores.ts); until then it opens the Get the app modal. Web is
// always business.mesita.ai. While the Business App is later (MESITA-7225)
// /business-portal offers only the web, in its one button, "Open Mesita
// for Businesses" (never "portal" or "web", MESITA-7384; Pato: "don't
// mention business.mesita.ai", MESITA-7297).

/** The title, all white (MESITA-6862); the catalogs may still star words,
 *  which drop here. */
export function Accent({ text }: { text: string }) {
  return <>{text.replaceAll("*", "")}</>;
}

export function AppleMark() {
  return (
    <svg
      aria-hidden
      viewBox="0 0 24 24"
      className="size-[18px] shrink-0 md:size-5"
      fill="currentColor"
    >
      <path d="M16.37 12.6c-.02-2.2 1.8-3.27 1.88-3.32-1.03-1.5-2.62-1.7-3.18-1.73-1.35-.14-2.64.8-3.33.8-.69 0-1.74-.78-2.87-.76-1.47.02-2.83.86-3.59 2.18-1.53 2.66-.39 6.6 1.1 8.75.73 1.05 1.6 2.24 2.73 2.2 1.1-.05 1.51-.71 2.84-.71 1.32 0 1.7.71 2.86.69 1.18-.02 1.93-1.07 2.65-2.13.84-1.22 1.18-2.4 1.2-2.47-.03-.01-2.3-.88-2.33-3.5zM14.2 6.13c.6-.73 1.01-1.75.9-2.76-.87.03-1.92.58-2.54 1.31-.56.65-1.05 1.68-.92 2.68.97.07 1.96-.5 2.56-1.23z" />
    </svg>
  );
}

export function AndroidMark() {
  return (
    <svg
      aria-hidden
      viewBox="0 0 24 24"
      className="size-[18px] shrink-0 md:size-5"
      fill="currentColor"
    >
      <path d="M17.6 9.48 19.44 6.3a.38.38 0 0 0-.66-.38l-1.86 3.22a11.4 11.4 0 0 0-9.84 0L5.22 5.92a.38.38 0 0 0-.66.38L6.4 9.48A10.8 10.8 0 0 0 1 18h22a10.8 10.8 0 0 0-5.4-8.52zM7 15.25a1.25 1.25 0 1 1 0-2.5 1.25 1.25 0 0 1 0 2.5zm10 0a1.25 1.25 0 1 1 0-2.5 1.25 1.25 0 0 1 0 2.5z" />
    </svg>
  );
}

/** THE PHONE'S HEADER ON AN APP PAGE (MESITA-6984): the dark plum band (MESITA-7442), the
 *  Mesita tile (a link to Discover), the app's name and how to download it.
 *  Below md only; from md the top bar and the name row take over. */
function AppHeader({ name, line }: { name: string; line: string }) {
  return (
    <header
      className="guest-web border-ds-ink bg-ds-ink text-ds-on-dark sticky top-0 z-40 flex h-16 shrink-0 items-center gap-3 border-b px-5 md:hidden"
      data-phone-mesita-header
    >
      <Link
        href="/discover"
        aria-label="Mesita"
        className="bg-ds-paper/10 focus-visible:ring-ds-pink-200 flex size-[38px] shrink-0 items-center justify-center rounded-(--ds-radius-md) outline-none focus-visible:ring-2"
        data-home-wordmark
      >
        <span
          aria-hidden
          className="bg-ds-paper size-6 [mask:url(/brand/mark-white.svg)_center/contain_no-repeat]"
        />
      </Link>
      <div className="min-w-0">
        <p className="text-ds-on-dark truncate text-xl leading-6 font-extrabold tracking-[-0.02em]">
          {name}
        </p>
        <p className="text-ds-on-dark-muted truncate text-[13px] leading-[17px]">
          {line}
        </p>
      </div>
    </header>
  );
}

// An outbound arrow on every store button (MESITA-6984); three in a row on a
// phone (Businesses) leave no room for it, so "Android" stays whole.
const OUT = (
  <ArrowUpRight
    aria-hidden
    className="size-[15px] shrink-0 opacity-70 md:size-[17px] [.three_&]:hidden md:[.three_&]:block"
    strokeWidth={2.4}
  />
);

// Black, white words; 58px with larger words from md ("the buttons to
// small"). Three on a phone (Business) take 15px words and tighter gaps,
// so "Android" fits at 375px (MESITA-6893).
const BUTTON =
  "flex h-12 min-w-0 flex-1 cursor-pointer items-center justify-center gap-2 rounded-full bg-ds-ink px-2 text-base font-bold whitespace-nowrap text-ds-on-dark transition outline-none hover:opacity-90 [.three_&]:text-[15px] md:[.three_&]:text-[17px]/[22px] active:scale-[0.98] focus-visible:ring-2 focus-visible:ring-ds-ink focus-visible:ring-offset-2 md:h-[58px] md:text-[17px]/[22px]";

function Store({
  href,
  icon,
  label,
}: {
  href: string | null;
  icon: ReactNode;
  label: string;
}) {
  const inner = (
    <>
      {icon}
      <span className="truncate">{label}</span>
      {OUT}
    </>
  );
  // No store address yet: the button is inert (no arrow, no modal), as the
  // modals' store pills are; the page already says everything a modal would
  // (Pato: "modals are redundant", MESITA-7300).
  return href ? (
    <a href={href} className={BUTTON} data-store-button>
      {inner}
    </a>
  ) : (
    <span
      aria-disabled
      className={`${BUTTON} cursor-default hover:opacity-100 active:scale-100`}
      data-store-button
    >
      {icon}
      <span className="truncate">{label}</span>
    </span>
  );
}

type Kind = "consumer" | "business";

const UNBUILT =
  "bg-ds-fill text-ds-muted flex h-6 shrink-0 items-center rounded-full px-2 text-[13px] leading-[18px] font-semibold tracking-normal";

// `unbuilt` marks a product a place cannot get yet: it wears a grey capsule
// (`<key>.badge`), because a public page never shows an unbuilt product as
// live. Mesita Capital is the same name Business and For Investors use
// (Forward Sales until MESITA-7773, Mesita Resale until MESITA-7719; Pato, 2026-12-22, MESITA-7683: "as a third perk add credit"): Mesita
// pays today for food and drinks the place serves later. It is a purchase,
// never a loan, so its words never say credit, lend or loan.
const FEATURES: Record<
  Kind,
  { key: string; Icon: LucideIcon; unbuilt?: boolean }[]
> = {
  consumer: [
    { key: "find", Icon: Compass },
    { key: "save", Icon: Tag },
    { key: "reward", Icon: Stamp },
    { key: "book", Icon: Phone },
  ],
  business: [
    { key: "discovery", Icon: MapPin },
    { key: "regulars", Icon: Stamp },
    { key: "prepaid", Icon: Banknote },
    { key: "advance", Icon: HandCoins, unbuilt: true },
  ],
};

const VOUCHER_SIZES = ["small", "medium", "big"] as const;

/** THE THREE VOUCHERS (MESITA-8106, Pato 2026-12-28), under Prepayments on
 *  the business page: what a guest pays, and the credit they get on top. The
 *  numbers are the server's twins (lib/credit-terms.ts), never typed here. */
function Vouchers() {
  const t = useT();
  return (
    <ul
      className="grid w-full grid-cols-3 gap-2 md:col-start-2 2xl:col-span-2"
      data-guest-vouchers
    >
      {VOUCHER_SIZES.map((size) => (
        <li
          key={size}
          className="bg-ds-fill min-w-0 rounded-(--ds-radius-md) px-2 py-1.5 md:px-1.5 md:py-0.5 lg:px-3 2xl:py-1.5"
        >
          <span className="text-ds-muted flex justify-between gap-1 text-[13px] leading-[18px]">
            <span>{t(`guest.apps.listing.vouchers.${size}`)}</span>
            <span>+{pct(VOUCHERS[size].bonus_bps)}</span>
          </span>
          <span className="text-ds-ink block text-[15px] leading-5 font-bold">
            {mxn(VOUCHERS[size].price_cents)}
          </span>
        </li>
      ))}
    </ul>
  );
}

export function AppListing({ kind }: { kind: Kind }) {
  const t = useT();
  const consumer = kind === "consumer";
  // Both stores and the web, or the web alone (lib/business-app-open.ts).
  const stores = consumer || BUSINESS_APP_OPEN;
  const WebIcon = stores ? Globe : Shop;
  const iphone = t("guest.apps.platform.iphone");
  const android = t("guest.apps.platform.android");
  return (
    <main
      className="guest-web bg-ds-paper text-ds-ink flex h-[calc(100dvh-4.5rem-env(safe-area-inset-bottom))] flex-col overflow-hidden md:grid md:grid-cols-[minmax(0,0.8fr)_minmax(0,1fr)] md:gap-8 md:overflow-y-auto md:p-6 lg:h-[calc(100dvh-4rem)] lg:gap-12 lg:p-8 lg:pr-14 xl:gap-16 xl:pr-[72px]"
      {...{ [consumer ? "data-guest-app" : "data-guest-business"]: true }}
    >
      <AppHeader
        name={t(
          consumer ? "guest.apps.forConsumers" : "guest.apps.forBusinesses",
        )}
        line={t(
          consumer
            ? "guest.apps.listing.consumerHeader"
            : stores
              ? "guest.apps.listing.businessHeader"
              : "guest.apps.listing.businessWeb",
        )}
      />
      {/* THE PHOTO, the slogan on it and nothing else ("I like the idea of a
          clean image"): friends under the Cerro de la Silla, or a chef-owner
          in his busy restaurant. */}
      <section className="bg-ds-ink text-ds-on-dark relative isolate flex min-h-0 flex-1 flex-col justify-end overflow-hidden px-5 pb-[46px] md:rounded-(--ds-radius-xl) md:p-10">
        <Image
          src={
            consumer ? "/guest/app-consumer.webp" : "/guest/app-business.webp"
          }
          alt=""
          fill
          priority
          sizes="(min-width: 768px) 50vw, 100vw"
          className={`-z-20 object-cover ${consumer ? "object-[50%_45%]" : "object-[72%_15%]"}`}
        />
        <div
          aria-hidden
          className={`absolute inset-0 -z-10 md:hidden ${consumer ? "bg-[linear-gradient(to_top,rgba(0,0,0,0.72),rgba(0,0,0,0)_55%)]" : "bg-[linear-gradient(to_top,rgba(0,0,0,0.78),rgba(0,0,0,0)_72%)]"}`}
        />
        <h1 className="text-[44px] leading-[1] font-extrabold tracking-[-0.045em] text-balance md:hidden [@media(max-height:700px)]:text-[28px]">
          <Accent
            text={t(
              consumer ? "guest.apps.consumerLine" : "guest.apps.businessLine",
            )}
          />
        </h1>
      </section>

      {/* On a phone the white sheet rounds over the photo's foot (the canvas). */}
      <div
        className={`bg-ds-paper relative z-10 -mt-6 flex shrink-0 flex-col rounded-t-(--ds-radius-xl) px-5 pt-3 pb-4 md:mt-0 md:justify-center md:gap-8 md:rounded-none md:bg-transparent md:p-0 lg:gap-8 md:[@media(max-height:800px)]:gap-4`}
      >
        {/* FROM MD (design D): the slogan as the headline. A phone's photo
            carries it. */}
        <p
          role="heading"
          aria-level={1}
          className={`text-ds-ink hidden text-[44px] leading-none font-bold tracking-[-0.045em] text-balance md:block lg:text-[56px] xl:text-[56px] md:[@media(max-height:800px)]:text-[44px]`}
        >
          <Accent
            text={t(
              consumer ? "guest.apps.consumerLine" : "guest.apps.businessLine",
            )}
          />
        </p>

        {/* WHAT IT DOES: rows split by hairlines (MESITA-6984). A phone: an
            icon, the product's name, a short line. From md: the pink icon
            (back since MESITA-7458, Pato on D without them: "keep the pink
            icons"), one big word and one sentence, the words in one column
            (a subgrid). Under 2xl the sentence sits under its word: the
            names are long (MESITA-8008), and beside them it ran to eight
            lines and pushed the third row off the one screen (MESITA-8014).
            Not a min-[…px] breakpoint: Tailwind emits those before md, and
            md wins (MESITA-8016). */}
        <ul className="md:border-ds-separator flex flex-col md:grid md:grid-cols-[auto_minmax(0,1fr)] md:gap-x-5 md:border-y 2xl:grid-cols-[auto_minmax(0,max-content)_minmax(11rem,1fr)]">
          {FEATURES[kind].map(({ key, Icon, unbuilt }, i) => (
            <li
              key={key}
              className={`flex flex-wrap gap-x-3 gap-y-2 py-2.5 md:col-span-2 md:grid md:grid-cols-subgrid md:items-center md:gap-x-5 md:gap-y-1 md:py-4 2xl:col-span-3 [@media(max-height:700px)]:py-2 md:[@media(max-height:800px)]:py-2.5 ${i ? "border-ds-separator md:border-ds-separator border-t" : ""}`}
            >
              <span className="bg-ds-tint text-ds-ink flex size-9 shrink-0 items-center justify-center rounded-(--ds-radius-md) md:row-span-2 md:size-12 md:self-center md:rounded-(--ds-radius-md) 2xl:row-span-1">
                <Icon
                  aria-hidden
                  className="size-[19px] md:size-6"
                  strokeWidth={2}
                />
              </span>
              <span className="flex min-w-0 flex-1 flex-col md:hidden">
                <span className="flex flex-wrap items-center gap-x-2 text-[15px] leading-5 font-bold">
                  {t(`guest.apps.listing.${key}.title`)}
                  {unbuilt ? (
                    <span className={UNBUILT}>
                      {t(`guest.apps.listing.${key}.badge`)}
                    </span>
                  ) : null}
                </span>
                <span className="text-ds-muted text-[13px] leading-[19px]">
                  {t(`guest.apps.listing.${key}.short`)}
                </span>
              </span>
              {/* The product's name, as a phone prints it (MESITA-7459, Pato:
                  "use words"; Discovery, Discounts, Reservations, in that order
                  since MESITA-7540, one word each since MESITA-8022). */}
              <span className="text-ds-ink hidden text-[22px] leading-[1.1] font-bold tracking-[-0.03em] md:flex md:flex-col md:items-start md:gap-1.5 lg:text-[22px] xl:text-[28px]">
                {t(`guest.apps.listing.${key}.title`)}
                {unbuilt ? (
                  <span className={UNBUILT} data-guest-unbuilt>
                    {t(`guest.apps.listing.${key}.badge`)}
                  </span>
                ) : null}
              </span>
              <span className="text-ds-muted hidden text-[17px] leading-[1.4] md:col-start-2 md:block md:text-pretty 2xl:col-start-auto 2xl:pl-2 2xl:text-[20px]">
                {t(`guest.apps.listing.${key}.say`)}
              </span>
              {key === "prepaid" ? <Vouchers /> : null}
            </li>
          ))}
        </ul>

        {/* THE STORES, over a hairline on a phone ("a line also dividing").
            Three do not fit one row until 2xl: Web takes
            its own. */}
        <div className="md:flex md:flex-wrap md:items-center md:gap-x-6 md:gap-y-4">
          <div
            className={`border-ds-separator mt-2 flex border-t pt-4 md:mt-0 md:min-w-[300px] md:flex-1 md:gap-3 md:border-0 md:pt-0 ${consumer || !stores ? "gap-2" : "three gap-2 md:grid md:grid-cols-2 2xl:flex"}`}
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
                <WebIcon
                  aria-hidden
                  className="size-[18px] shrink-0 md:size-5"
                  strokeWidth={2.2}
                />
                <span className="truncate">
                  {stores
                    ? t("guest.apps.platform.web")
                    : t("guest.apps.openPortal")}
                </span>
                {OUT}
              </a>
            )}
          </div>

          {/* FROM MD ONLY ("in the web view, only in the web view, add qr"):
            a small QR to this page beside the buttons (design B, kept in D; a grey box
            under them before). No Terms or Privacy (MESITA-6915). */}
          <div className="hidden shrink-0 items-center gap-3 md:flex">
            <AppQr
              size={58}
              value={consumer ? APP_URL : "https://mesita.ai/business-portal"}
              className="border-ds-separator shrink-0 rounded-(--ds-radius-md) p-2"
            />
            <p className="text-ds-muted max-w-[100px] text-[15px] leading-5">
              {t(
                consumer
                  ? "guest.apps.listing.scanMesita"
                  : "guest.apps.listing.scanShort",
              )}
            </p>
          </div>
        </div>

        {/* MESITA MINI (MESITA-8066, Pato 2026-12-26: "show both"): the other
            guest app, one place's own, said once as a grey row and never as a
            second pitch: it shares Discounts, Rewards and Reservations with
            Mesita, and nothing on this page can open it (a guest gets it from
            the QR at a place). Not built yet, so it wears the capsule; it is
            text, never a button. */}
        {consumer ? (
          <p
            className="bg-ds-fill text-ds-muted mt-3 rounded-(--ds-radius-md) px-3 py-2.5 text-[13px] leading-[18px] md:mt-0 md:px-4 md:py-3 md:text-[15px] md:leading-[22px]"
            data-guest-mini
          >
            <span className="text-ds-ink mr-2 inline-flex flex-wrap items-center gap-x-2 align-middle text-[15px] leading-5 font-bold md:text-[17px]">
              {t("guest.apps.listing.mini.title")}
              <span
                className="bg-ds-paper text-ds-muted flex h-6 shrink-0 items-center rounded-full px-2 text-[13px] leading-[18px] font-semibold tracking-normal"
                data-guest-unbuilt
              >
                {t("guest.apps.listing.mini.badge")}
              </span>
            </span>
            <span className="block md:hidden">
              {t("guest.apps.listing.mini.line")}
            </span>
            <span className="hidden md:block">
              {t("guest.apps.listing.mini.say")}
            </span>
          </p>
        ) : null}
      </div>
    </main>
  );
}
