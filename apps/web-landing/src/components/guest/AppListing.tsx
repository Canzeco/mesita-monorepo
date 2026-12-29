"use client";

import {
  ArrowUpRight,
  Banknote,
  Check,
  ChevronRight,
  Compass,
  Globe,
  HandCoins,
  type LucideIcon,
  MapPin,
  Minus,
  Phone,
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
  MINI_APP_STORE_URL,
  MINI_PLAY_STORE_URL,
  PLAY_STORE_URL,
} from "@/lib/app-stores";
import { BUSINESS_APP_OPEN } from "@/lib/business-app-open";
import { mxn, pct, VOUCHERS } from "@/lib/credit-terms";
import { APP_URL, AppQr } from "./AppQr";

// THE APP PAGES (MESITA-6889): /consumer-app is For Consumers and
// /business-portal For Businesses. One layout for both.
//
// Since MESITA-8107 (Pato by voice, 2026-12-28: "hazlas scrolleables
// siempre", "que contengan la misma información") a page scrolls and says the
// same words at every width; only the layout changes. Three parts:
//   1. The pitch: the photo, the slogan, what it does and the buttons. Under
//      md the photo is on top with the slogan on it, and a white sheet laps
//      over its foot; from md the photo is a rounded card on the left, and
//      the slogan, the rows, the buttons and a QR are on the right.
//   2. The two guest apps, Mesita and Mesita Mini, side by side from md: what
//      each has and, on For Consumers, its store buttons and why there are
//      two. Mini names no other app, so this page is where a guest reads it.
//   3. Frequently asked questions, each opening in place.
//
// A store button links its store once its address is set
// (lib/app-stores.ts); until then it is inert. While the Business App is
// later (MESITA-7225) /business-portal offers only the web, in its one
// button, "Open Mesita for Businesses" (never "portal" or "web",
// MESITA-7384; Pato: "don't mention business.mesita.ai", MESITA-7297).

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
// live. Capital is a purchase, never a loan, so its words never say credit,
// lend or loan. Discovery comes last for a guest: the reason to come is what
// buying ahead gives them (MESITA-8107).
const FEATURES: Record<
  Kind,
  { key: string; Icon: LucideIcon; unbuilt?: boolean }[]
> = {
  consumer: [
    { key: "save", Icon: Tag },
    { key: "book", Icon: Phone },
    { key: "find", Icon: Compass },
  ],
  business: [
    { key: "discovery", Icon: MapPin },
    { key: "prepaid", Icon: Banknote },
    { key: "advance", Icon: HandCoins, unbuilt: true },
  ],
};

const QUESTIONS: Record<Kind, readonly string[]> = {
  consumer: ["where", "bonus", "expire", "gift"],
  business: ["paid", "owe", "capital", "apps"],
};

const APPS = ["mesita", "mini"] as const;

const BAND = "px-5 py-14 md:px-8 md:py-20 lg:px-14 xl:px-[72px]";
const H2 =
  "text-ds-ink text-[28px] leading-[34px] font-bold tracking-[-0.03em] text-balance md:text-[44px] md:leading-[50px]";

/** THE TWO GUEST APPS, one box each with the same three products, so what
 *  Mini leaves out is seen and not explained. */
function TwoApps({ kind }: { kind: Kind }) {
  const t = useT();
  const T = `guest.apps.listing.two.${kind}`;
  const consumer = kind === "consumer";
  return (
    <section
      id="two-apps"
      className={`${BAND} bg-ds-fill flex scroll-mt-16 flex-col gap-8 md:gap-10`}
      data-guest-two-apps
    >
      <div className="flex max-w-[720px] flex-col gap-3 md:gap-4">
        <h2 className={H2}>{t(`${T}.title`)}</h2>
        <p className="text-ds-muted text-[17px] leading-[26px] text-pretty">
          {t(`${T}.line`)}
        </p>
      </div>
      <div className="grid gap-4 md:grid-cols-2 md:gap-6">
        {APPS.map((app) => (
          <div
            key={app}
            className="bg-ds-paper flex flex-col gap-4 rounded-(--ds-radius-xl) p-6 md:p-8"
            data-guest-app-box={app}
          >
            <div className="flex flex-col gap-2">
              <h3 className="text-[22px] leading-7 font-bold tracking-[-0.02em]">
                {t(`guest.apps.listing.two.${app}`)}
              </h3>
              <p className="text-ds-muted text-[17px] leading-[26px] text-pretty">
                {t(`${T}.${app}`)}
              </p>
            </div>
            <ul className="flex flex-col gap-2 text-[17px] leading-6 font-semibold">
              {FEATURES.consumer.map(({ key }) => {
                const has = app === "mesita" || key !== "find";
                const Mark = has ? Check : Minus;
                return (
                  <li
                    key={key}
                    className={`flex items-center gap-2.5 ${has ? "" : "text-ds-muted font-normal"}`}
                  >
                    <Mark
                      aria-hidden
                      className="size-5 shrink-0"
                      strokeWidth={2.4}
                    />
                    {has
                      ? t(`guest.apps.listing.${key}.title`)
                      : t("guest.apps.listing.two.without")}
                  </li>
                );
              })}
            </ul>
            {consumer ? (
              <div className="mt-auto flex gap-2 pt-2 md:gap-3">
                <Store
                  href={app === "mini" ? MINI_APP_STORE_URL : APP_STORE_URL}
                  icon={<AppleMark />}
                  label={t("guest.apps.platform.iphone")}
                />
                <Store
                  href={app === "mini" ? MINI_PLAY_STORE_URL : PLAY_STORE_URL}
                  icon={<AndroidMark />}
                  label={t("guest.apps.platform.android")}
                />
              </div>
            ) : null}
          </div>
        ))}
      </div>
      <div className="flex max-w-[720px] flex-col gap-2">
        <h3 className="text-[22px] leading-7 font-bold tracking-[-0.02em]">
          {t(`${T}.whyTitle`)}
        </h3>
        <p className="text-ds-muted text-[17px] leading-[26px] text-pretty">
          {t(`${T}.why`)}
        </p>
      </div>
    </section>
  );
}

function Questions({ kind }: { kind: Kind }) {
  const t = useT();
  const Q = `guest.apps.listing.faq`;
  return (
    <section
      id="questions"
      className={`${BAND} flex scroll-mt-16 flex-col gap-8 lg:grid lg:grid-cols-[5fr_7fr] lg:items-start lg:gap-[72px]`}
      data-guest-questions
    >
      <h2 className={H2}>{t(`${Q}.title`)}</h2>
      <div className="border-ds-separator border-b">
        {QUESTIONS[kind].map((q) => (
          <details key={q} className="border-ds-separator group border-t">
            <summary className="flex cursor-pointer list-none items-center justify-between gap-4 py-5 text-[17px] leading-6 font-semibold [&::-webkit-details-marker]:hidden">
              {t(`${Q}.${kind}.${q}.q`)}
              <ChevronRight
                aria-hidden
                className="size-5 shrink-0 transition-transform group-open:rotate-90"
                strokeWidth={2.4}
              />
            </summary>
            <p className="text-ds-muted pb-6 text-[17px] leading-[26px] text-pretty">
              {t(`${Q}.${kind}.${q}.a`)}
            </p>
          </details>
        ))}
      </div>
    </section>
  );
}

const VOUCHER_SIZES = ["small", "medium", "big"] as const;

/** THE THREE VOUCHERS (MESITA-8108, Pato 2026-12-28), under Discounts on the
 *  consumers page only (the business page names none, MESITA-8107): what a
 *  guest pays and the bonus on top. The numbers are the server's twins
 *  (lib/credit-terms.ts), never typed here. */
function Vouchers() {
  const t = useT();
  return (
    <ul
      className="grid w-full grid-cols-3 gap-2 md:pl-[68px]"
      data-guest-vouchers
    >
      {VOUCHER_SIZES.map((size) => (
        <li
          key={size}
          className="bg-ds-fill min-w-0 rounded-(--ds-radius-md) px-2 py-1.5 md:px-1.5 lg:px-3"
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
      className="guest-web bg-ds-paper text-ds-ink flex min-h-full flex-col"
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
      <div className="flex flex-col md:grid md:min-h-[600px] md:grid-cols-[minmax(0,0.8fr)_minmax(0,1fr)] md:gap-8 md:p-6 lg:min-h-[min(760px,calc(100dvh-4rem))] lg:gap-12 lg:p-8 lg:pr-14 xl:gap-16 xl:pr-[72px]">
        {/* THE PHOTO, the slogan on it and nothing else ("I like the idea of a
          clean image"): friends under the Cerro de la Silla, or a chef-owner
          in his busy restaurant. */}
        <section className="bg-ds-ink text-ds-on-dark relative isolate flex h-[min(60dvh,480px)] flex-col justify-end overflow-hidden px-5 pb-[46px] md:h-auto md:rounded-(--ds-radius-xl) md:p-10">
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
          <h1 className="text-[44px] leading-[1] font-extrabold tracking-[-0.045em] text-balance md:hidden">
            <Accent
              text={t(
                consumer
                  ? "guest.apps.consumerLine"
                  : "guest.apps.businessLine",
              )}
            />
          </h1>
        </section>

        {/* On a phone the white sheet rounds over the photo's foot (the canvas). */}
        <div
          className={`bg-ds-paper relative z-10 -mt-6 flex shrink-0 flex-col rounded-t-(--ds-radius-xl) px-5 pt-3 pb-10 md:mt-0 md:justify-center md:gap-8 md:rounded-none md:bg-transparent md:p-0 lg:gap-8`}
        >
          {/* FROM MD (design D): the slogan as the headline. A phone's photo
            carries it. */}
          <p
            role="heading"
            aria-level={1}
            className={`text-ds-ink hidden text-[44px] leading-none font-bold tracking-[-0.045em] text-balance md:block lg:text-[56px] xl:text-[56px]`}
          >
            <Accent
              text={t(
                consumer
                  ? "guest.apps.consumerLine"
                  : "guest.apps.businessLine",
              )}
            />
          </p>

          {/* WHAT IT DOES: rows split by hairlines, each the product's icon on
            pink, its name and one line, the same words at every width. */}
          <ul className="md:border-ds-separator flex flex-col md:border-y">
            {FEATURES[kind].map(({ key, Icon, unbuilt }, i) => (
              <li
                key={key}
                className={`flex flex-wrap items-start gap-x-4 gap-y-3 py-4 md:gap-x-5 md:py-5 ${i ? "border-ds-separator border-t" : ""}`}
              >
                <span className="bg-ds-tint text-ds-ink flex size-11 shrink-0 items-center justify-center rounded-(--ds-radius-md) md:size-12">
                  <Icon aria-hidden className="size-6" strokeWidth={2} />
                </span>
                <div className="flex min-w-0 flex-1 flex-col gap-1">
                  <h2 className="flex flex-wrap items-center gap-x-2.5 gap-y-1 text-[20px] leading-6 font-bold tracking-[-0.02em] md:text-[22px] md:leading-7">
                    {t(`guest.apps.listing.${key}.title`)}
                    {unbuilt ? (
                      <span className={UNBUILT} data-guest-unbuilt>
                        {t(`guest.apps.listing.${key}.badge`)}
                      </span>
                    ) : null}
                  </h2>
                  <p className="text-ds-muted text-[17px] leading-6 text-pretty">
                    {t(`guest.apps.listing.${key}.line`)}
                  </p>
                </div>
                {key === "save" ? <Vouchers /> : null}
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
        </div>
      </div>
      <TwoApps kind={kind} />
      <Questions kind={kind} />
    </main>
  );
}
