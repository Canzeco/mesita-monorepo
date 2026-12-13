"use client";

import Image from "next/image";
import Link from "next/link";

import { AppQr } from "@/components/guest/AppQr";
import { openAddPlace } from "@/components/guest/add/open-add-place";
import { routeHref } from "@/components/guest/routes";
import { BUSINESS_URL } from "@/components/landing/urls";
import { useLocale, useT } from "@/i18n/useT";
import { LIVE_STORES } from "@/lib/app-stores";
import {
  BID_AMOUNTS_CENTS,
  BID_BONUS,
  bidFallMinutes,
  bidMinutes,
  CONNECT_COUNTRIES,
  type ConnectCountry,
  mxn,
  pct,
  voucherCreditCents,
  VOUCHERS,
} from "@/lib/credit-terms";
import {
  bidFeePct,
  usd,
  voucherFeePct,
  voucherKeepPct,
} from "@/lib/platform-prices";

// MESITA BUSINESS (MESITA-6627, the "Business page — desktop (1440)" artboard
// of the design canvas; Pato 2026-12-10: "Liquidity that comes with future
// customers"): the page a restaurant, café or bar reads, at /business (/about
// redirects here, 308). It sells liquidity, never "instant": a guest pays
// today for meals later. Six sections, the names 🦚 Core gives them:
//
//   top bar      pink: the mark · Mesita · Home Search Business App
//   hero         white: the chip, headline, lede, Create and Claim, "No
//                bank, no loan, no equity.", the countries, the image with a
//                voucher receipt (MESITA-6810)
//   how it works ink: three numbered steps, the money's path
//   #solutions   grey: Business Solutions, Place Discovery · Prepaid Sales
//   #mechanisms  white: Credit Mechanisms, Vouchers · Bids · Gifts
//   #modules     grey: Business Modules, Monitor · Manage
//   #pricing     white: Business Pricing, Business Free · Business Premier
//   #app         grey: Download the App, the QR in a pink box
//   close        white: an ink card, "Get cash before the meal."
//
// It narrows in three steps: under 1000px the hero, the mechanisms, the
// modules and the app band stack; under 860px the two-card rows do; under
// 700px the type and the padding shrink.
//
// THREE LANGUAGES: every word is a `guest.business.*` key of
// i18n/locales/{en,es-MX,pt-BR}.json. Product, plan and module names stay
// English in every language. NUMBERS COME FROM CONFIG, never from the
// catalog: Premier's price, the fees (0% on vouchers, 10% on bids) and what a place keeps from
// lib/platform-prices.ts (the page never names Pro or Max); the voucher
// sizes, the bid amounts and bonus fall, and the countries from
// lib/credit-terms.ts. Both are twins of the server's, pinned by tests.

/** Bids are drawn only while the `bids` flag is on in production: on since
 *  MESITA-6574 (2026-12-10), so this is true (MESITA-6633). The landing is
 *  anonymous and no `consumer-*` read answers the flag, so, like /pricing's
 *  PREMIER_RENEWS, the PR that turns `bids` off flips this back. Off, the
 *  Bids card, chip, module and pricing words are gone. */
export const BIDS_ON = true;

/* The stores the guest app is live in come from lib/app-stores.ts
 * (MESITA-6620): empty until Pato sets a store address on launch day
 * (MESITA-6443), so until then the QR alone points at mesita.ai/app. A live
 * store shows a plain text button; the official badge files replace it on
 * launch day. */

const INK = "#141414";
// THE Mesita pink (brand.json role brand-pink, --brand-pink-500).
const GREY = "#f5f5f5";
const PINK = "#fb2b7b";
// The header's wine (MESITA-6651, Pato: "that pink looks like shit, make it
// like wine"): brand-pink-800, 8.89:1 with white; the lit pill's word too.
const WINE = "#940543";
const NS = "guest.business";

const FLAGS: Record<ConnectCountry, string> = {
  MX: "🇲🇽",
  US: "🇺🇸",
  CA: "🇨🇦",
};

/** A full-width band; the content stays in the 1360px column. */
function Band({
  id,
  grey = false,
  className = "",
  children,
}: {
  id?: string;
  grey?: boolean;
  className?: string;
  children: React.ReactNode;
}) {
  return (
    <section
      id={id}
      className="scroll-mt-20"
      style={{ background: grey ? GREY : "#ffffff" }}
    >
      <div
        className={`mx-auto w-full max-w-[1360px] px-5 py-16 min-[700px]:px-10 min-[700px]:py-[104px] ${className}`}
      >
        {children}
      </div>
    </section>
  );
}

function Head({ title, lede }: { title: string; lede: string }) {
  return (
    <>
      <h2 className="text-[30px] leading-[1.1] font-extrabold tracking-[-0.025em] min-[700px]:text-[40px]">
        {title}
      </h2>
      <p className="mt-3 max-w-[720px] text-xl leading-[1.45] text-[#5d5d5d]">
        {lede}
      </p>
    </>
  );
}

function Chip({
  children,
  className,
}: {
  children: string;
  className: string;
}) {
  return (
    <span
      className={`inline-flex h-8 items-center rounded-full px-3.5 text-sm font-bold whitespace-nowrap ${className}`}
    >
      {children}
    </span>
  );
}

/** A round tick, then the line. */
function Check({
  children,
  ring,
  tick,
}: {
  children: string;
  ring: string;
  tick: string;
}) {
  return (
    <li className="flex items-start gap-3">
      <span
        className="mt-0.5 flex size-[22px] shrink-0 items-center justify-center rounded-full text-[13px] font-extrabold"
        style={{ background: ring, color: tick }}
        aria-hidden
      >
        ✓
      </span>
      <span>{children}</span>
    </li>
  );
}

/** One Business Solution: a coloured card, its promise, ticks, and chips
 *  naming what is inside. */
function Solution({
  emoji,
  name,
  line,
  items,
  chips,
  color,
  lineColor,
}: {
  emoji: string;
  name: string;
  line: string;
  items: string[];
  chips: string[];
  color: string;
  lineColor: string;
}) {
  return (
    <div
      className="flex flex-col rounded-[12px] px-6 py-7 text-white min-[700px]:p-10"
      style={{ background: color }}
    >
      <span
        className="flex size-16 items-center justify-center rounded-[10px] bg-white/[0.14] text-[34px]"
        aria-hidden
      >
        {emoji}
      </span>
      <p className="mt-7 text-[32px] leading-[1.05] font-extrabold tracking-[-0.025em] min-[700px]:text-[40px]">
        {name}
      </p>
      <p className="mt-2.5 text-xl leading-[1.4]" style={{ color: lineColor }}>
        {line}
      </p>
      <ul className="mt-7 mb-8 flex flex-col gap-3.5 text-[17px] leading-[1.45]">
        {items.map((item) => (
          <Check key={item} ring="rgba(255,255,255,0.18)" tick="#ffffff">
            {item}
          </Check>
        ))}
      </ul>
      <div className="mt-auto flex flex-wrap gap-2 border-t border-white/[0.18] pt-6">
        {chips.map((chip) => (
          <Chip key={chip} className="bg-white/[0.14] text-white">
            {chip}
          </Chip>
        ))}
      </div>
    </div>
  );
}

/** One Credit Mechanism: who acts (the pink tag), then plain text
 *  (MESITA-6719, Pato: "write in normal text inside boxes"). */
function Mechanism({
  emoji,
  name,
  tag,
  line,
  body,
}: {
  emoji: string;
  name: string;
  tag: string;
  line: string;
  body: string;
}) {
  return (
    <div
      className="flex flex-col gap-4 rounded-[12px] p-6 min-[700px]:p-8"
      style={{ background: GREY }}
    >
      <div className="flex flex-wrap items-center gap-3.5">
        <span
          className="flex size-[52px] shrink-0 items-center justify-center rounded-xl bg-white text-[28px]"
          aria-hidden
        >
          {emoji}
        </span>
        <span className="min-w-0 flex-1 text-[28px] font-extrabold tracking-[-0.02em]">
          {name}
        </span>
        <Chip className="shrink-0 bg-[#ffe4ec] text-[#bb0056]">{tag}</Chip>
      </div>
      <p className="text-[17px] leading-[1.55] text-[#3a3a3a]">{line}</p>
      <p className="text-[17px] leading-[1.55] text-[#3a3a3a]">{body}</p>
    </div>
  );
}

type Module = { emoji: string; name: string; line: string };

/** One side of the console: its name, a tag, and a tile per module. */
function Modules({
  name,
  tag,
  wide,
  modules,
}: {
  name: string;
  tag: string;
  wide: boolean;
  modules: Module[];
}) {
  return (
    <div className="rounded-[12px] bg-white px-6 py-7 min-[700px]:p-8">
      <div className="flex flex-wrap items-baseline gap-x-3 gap-y-1">
        <span className="text-[28px] font-extrabold tracking-[-0.02em]">
          {name}
        </span>
        <span className="text-base text-[#5d5d5d]">{tag}</span>
      </div>
      <div
        className={`mt-6 grid grid-cols-2 gap-3 ${wide ? "min-[700px]:grid-cols-3" : ""}`}
      >
        {modules.map((m) => (
          <div
            key={m.name}
            className="flex flex-col gap-3 rounded-[10px] p-4 min-[700px]:p-5"
            style={{ background: GREY }}
          >
            <span
              className="flex size-11 items-center justify-center rounded-xl bg-white text-[22px]"
              aria-hidden
            >
              {m.emoji}
            </span>
            <span className="flex flex-col gap-1">
              <span className="text-lg font-bold">{m.name}</span>
              <span className="text-[15px] leading-[1.4] text-[#4a4a4a]">
                {m.line}
              </span>
            </span>
          </div>
        ))}
      </div>
    </div>
  );
}

/** One plan: its name and tag, the price, a note, ticks, and its door. */
function Plan({
  name,
  tag,
  price,
  per,
  note,
  items,
  cta,
  dark = false,
}: {
  name: string;
  tag: string;
  price: string;
  per?: string;
  note: string;
  items: string[];
  cta: string;
  dark?: boolean;
}) {
  const muted = dark ? "text-[#a3a3a3]" : "text-[#5d5d5d]";
  return (
    <div
      className={`flex flex-col rounded-[12px] px-6 py-7 min-[700px]:p-10 ${dark ? "text-white" : ""}`}
      style={{ background: dark ? INK : GREY }}
    >
      <div className="flex items-center justify-between gap-3">
        <span className="text-xl font-bold">{name}</span>
        <Chip
          className={
            dark ? "bg-white/[0.14] text-white" : "bg-white text-[#141414]"
          }
        >
          {tag}
        </Chip>
      </div>
      <p className="mt-5 text-[52px] leading-none font-extrabold tracking-[-0.04em] min-[700px]:text-[64px]">
        {price}
        {per ? (
          <span
            className={`ml-2.5 text-xl font-semibold tracking-normal ${muted}`}
          >
            {per}
          </span>
        ) : null}
      </p>
      <p className={`mt-3 text-[17px] ${muted}`}>{note}</p>
      <ul
        className={`mt-7 mb-9 flex flex-col gap-3.5 border-t pt-7 text-[17px] leading-[1.45] ${dark ? "border-[#2e2e2e]" : "border-[#e5e5e5]"}`}
      >
        {items.map((item) => (
          <Check
            key={item}
            ring={dark ? "rgba(0,214,111,0.18)" : "#d9f5e6"}
            tick={dark ? "#00d66f" : "#008a45"}
          >
            {item}
          </Check>
        ))}
      </ul>
      <a
        href={BUSINESS_URL}
        className={`mt-auto flex h-14 items-center justify-center rounded-full text-[17px] font-bold transition hover:opacity-90 ${dark ? "bg-white text-[#141414]" : "bg-[#141414] text-white"}`}
      >
        {cta}
      </a>
    </div>
  );
}

export function BusinessPage() {
  const t = useT();
  const locale = useLocale();
  const k = (key: string, vars: Record<string, string> = {}) =>
    t(`${NS}.${key}`, vars);

  const premier = usd("premier_pro_cents", locale);
  const fee = voucherFeePct();
  const keep = voucherKeepPct();
  const bidFee = bidFeePct();
  const money = (cents: number) => mxn(cents, locale);

  const voucherBody = k("mechanisms.vouchers.body", {
    smallPrice: money(VOUCHERS.small.price_cents),
    smallCredit: money(voucherCreditCents("small")),
    bigPrice: money(VOUCHERS.big.price_cents),
    bigCredit: money(voucherCreditCents("big")),
  });
  const bidBody = k("mechanisms.bids.body", {
    min: money(BID_AMOUNTS_CENTS[0]),
    max: money(BID_AMOUNTS_CENTS[BID_AMOUNTS_CENTS.length - 1]),
    start: pct(BID_BONUS.start_bps),
    floor: pct(BID_BONUS.floor_bps),
    fall: String(bidFallMinutes()),
    minutes: String(bidMinutes()),
  });

  const steps = [
    {
      name: k("how.buy.name"),
      line: k("how.buy.line", {
        price: money(VOUCHERS.big.price_cents),
        credit: money(voucherCreditCents("big")),
      }),
    },
    { name: k("how.cash.name"), line: k("how.cash.line", { keep }) },
    { name: k("how.back.name"), line: k("how.back.line") },
  ];

  const modules = (base: string, keys: [string, string][]): Module[] =>
    keys.map(([key, emoji]) => ({
      emoji,
      name: k(`${base}.${key}.name`),
      line: k(`${base}.${key}.line`),
    }));

  // The menu: Discover · Business (this page, lit) · App (MESITA-6683).
  const menu: [string, string, boolean][] = [
    [routeHref("home"), t("guest.nav.discover"), false],
    [routeHref("business"), k("nav.business"), true],
    [routeHref("app"), t("guest.nav.app"), false],
  ];

  const monitor: [string, string][] = [
    ["views", "👀"],
    ["visits", "🧾"],
    ["vouchers", "🎟️"],
    ...(BIDS_ON ? ([["bids", "🙋"]] as [string, string][]) : []),
    ["gifts", "🎁"],
    ["payouts", "🏦"],
  ];

  return (
    <div
      className="guest-web min-h-dvh overflow-x-clip bg-white text-[#141414]"
      data-guest-business
    >
      {/* The top bar (MESITA-6638, Pato 2026-12-10: "make the header red, it
          must be a menu header: Mesita Home Search Business App", then "the
          header mesita pink color"): THE Mesita pink, the mark and Mesita linking Home, the
          menu with Business lit (no Claim: the hero holds the doors,
          MESITA-6639). It is the page's
          only header: the shell's ink TopBar and the phone's bottom bar stand
          aside on /business. Below 700px the menu takes a second row. From md
          the shell's TopBar, the same menu on every route, takes its place
          (MESITA-6665). */}
      <header
        className="sticky top-0 z-30 flex min-h-[72px] flex-wrap items-center gap-x-3 px-5 pt-3 text-white min-[700px]:flex-nowrap min-[700px]:gap-4 min-[700px]:px-10 min-[700px]:pt-0 min-[860px]:gap-8 md:hidden"
        style={{ background: WINE }}
      >
        <Link
          href={routeHref("home")}
          className="flex items-center gap-2.5 text-xl tracking-[-0.03em] min-[700px]:text-2xl"
        >
          <Image
            src="/brand/mark-white.svg"
            alt=""
            width={30}
            height={30}
            className="size-[30px]"
          />
          <span className="font-extrabold">Mesita</span>
        </Link>
        <nav
          aria-label={t("guest.nav.label")}
          className="order-last -mx-5 mt-3 flex w-[calc(100%+2.5rem)] [scrollbar-width:none] gap-1 overflow-x-auto px-3.5 pb-2.5 min-[700px]:order-none min-[700px]:m-0 min-[700px]:w-auto min-[700px]:p-0"
        >
          {menu.map(([href, label, on]) => (
            <Link
              key={href}
              href={href}
              aria-current={on ? "page" : undefined}
              className={
                "rounded-full px-3.5 py-2 text-[15px] whitespace-nowrap transition min-[860px]:px-[18px] min-[860px]:py-2.5 " +
                (on
                  ? "bg-white font-bold"
                  : "font-semibold text-white hover:bg-white/15")
              }
              style={on ? { color: WINE } : undefined}
            >
              {label}
            </Link>
          ))}
        </nav>
      </header>

      <main>
        {/* HERO (MESITA-6810, Pato 2026-12-13: "lets design this business
            page better"): from 1000px it fills the first screen, the words
            at the left and the picture running to the window's edges at the
            right, a receipt on it showing a Big voucher paid today. Below
            1000px the words, then the picture as a rounded card. */}
        <section className="bg-white">
          <div className="mx-auto grid w-full max-w-[1600px] min-[1000px]:min-h-dvh min-[1000px]:grid-cols-[minmax(0,1fr)_minmax(0,0.82fr)]">
            <div className="flex min-w-0 flex-col justify-center px-5 pt-10 pb-10 min-[700px]:px-10 min-[700px]:pt-14 min-[1000px]:py-20 min-[1000px]:pr-12 xl:pl-16">
              <p className="inline-flex w-fit max-w-full items-center gap-2.5 rounded-full bg-[var(--brand-pink-50)] py-1.5 pr-4 pl-3 text-sm font-semibold text-[var(--brand-pink-800)]">
                <span
                  aria-hidden
                  className="size-2 shrink-0 rounded-full"
                  style={{ background: PINK }}
                />
                <span className="font-extrabold whitespace-nowrap">
                  Mesita Business
                </span>
                <span
                  aria-hidden
                  className="hidden opacity-40 min-[480px]:inline"
                >
                  ·
                </span>
                <span className="hidden truncate min-[480px]:inline">
                  {k("hero.eyebrow")}
                </span>
              </p>
              <h1 className="mt-6 text-[44px] leading-[0.98] font-extrabold tracking-[-0.045em] text-balance min-[700px]:text-[60px] min-[1000px]:text-[64px] xl:text-[72px] 2xl:text-[84px]">
                {k("hero.title")}
              </h1>
              <p className="mt-6 max-w-[560px] text-lg leading-[1.5] text-pretty text-[#5d5d5d] min-[700px]:text-[20px]">
                {k("hero.lede")}
              </p>
              <div className="mt-9 flex flex-col gap-3 min-[480px]:flex-row min-[480px]:flex-wrap min-[480px]:items-center">
                {/* Two doors (MESITA-6639): Create opens the guest web's one
                    Add a place dialog; Claim goes to Mesita Business. */}
                <button
                  type="button"
                  onClick={() => openAddPlace()}
                  className="inline-flex h-14 items-center justify-center rounded-full px-8 text-[17px] font-bold whitespace-nowrap text-white transition outline-none hover:opacity-90 focus-visible:ring-2 focus-visible:ring-[#141414] focus-visible:ring-offset-2"
                  style={{ background: INK }}
                >
                  {k("hero.add")}
                </button>
                <a
                  href={BUSINESS_URL}
                  className="inline-flex h-14 items-center justify-center rounded-full border-2 px-8 text-[17px] font-bold whitespace-nowrap transition outline-none hover:bg-[#f5f5f5] focus-visible:ring-2 focus-visible:ring-[#141414] focus-visible:ring-offset-2"
                  style={{ borderColor: INK, color: INK }}
                >
                  {k("hero.claim")}
                </a>
              </div>
              <div className="mt-10 flex flex-col gap-3 border-t border-[#ececec] pt-6 text-[15px]">
                <p className="flex items-center gap-2.5 font-semibold">
                  <span
                    aria-hidden
                    className="flex size-[22px] shrink-0 items-center justify-center rounded-full bg-[#d9f5e6] text-[12px] font-extrabold text-[#008a45]"
                  >
                    ✓
                  </span>
                  {k("hero.noDebt")}
                </p>
                <p className="flex flex-wrap items-center gap-x-3 gap-y-1.5 text-[#5d5d5d]">
                  <span>{k("hero.availableIn")}</span>
                  {CONNECT_COUNTRIES.map((code) => (
                    <span
                      key={code}
                      className="inline-flex items-center gap-1.5 rounded-full bg-[#f5f5f5] px-3 py-1 font-semibold text-[#141414]"
                    >
                      <span aria-hidden>{FLAGS[code]}</span>
                      {k(`countries.${code}`)}
                    </span>
                  ))}
                </p>
              </div>
            </div>
            <div className="relative mx-5 mb-10 aspect-[4/5] max-h-[640px] overflow-hidden rounded-[20px] min-[700px]:mx-10 min-[700px]:mb-14 min-[700px]:aspect-[16/11] min-[1000px]:m-0 min-[1000px]:mb-0 min-[1000px]:aspect-auto min-[1000px]:max-h-none min-[1000px]:rounded-none">
              <Image
                src="/business/hero.webp"
                alt=""
                fill
                priority
                sizes="(min-width: 1000px) 45vw, 100vw"
                className="object-cover object-[50%_62%]"
              />
              {/* The receipt: what one Big voucher does, from config. */}
              <div className="absolute inset-x-4 bottom-4 rounded-[18px] bg-white/95 p-4 shadow-[0_18px_50px_-12px_rgba(0,0,0,0.45)] backdrop-blur min-[480px]:right-auto min-[480px]:w-[320px] min-[700px]:bottom-6 min-[700px]:left-6 min-[700px]:p-5 min-[1000px]:bottom-10 min-[1000px]:left-10">
                <div className="flex items-center gap-3">
                  <span
                    aria-hidden
                    className="flex size-10 shrink-0 items-center justify-center rounded-xl bg-[var(--brand-pink-50)] text-xl"
                  >
                    🎟️
                  </span>
                  <span className="min-w-0 flex-1 truncate text-[17px] font-bold">
                    {k("hero.receipt.name")}
                  </span>
                  <span className="inline-flex h-7 shrink-0 items-center gap-1.5 rounded-full bg-[#d9f5e6] px-2.5 text-[13px] font-bold text-[#007a3d]">
                    <span aria-hidden>✓</span>
                    {k("hero.receipt.paid")}
                  </span>
                </div>
                <p className="mt-3 text-[34px] leading-none font-extrabold tracking-[-0.035em] min-[700px]:text-[40px]">
                  {money(VOUCHERS.big.price_cents)}
                </p>
                <p className="mt-2 text-[14px] leading-[1.4] text-[#5d5d5d]">
                  {k("hero.receipt.holds", {
                    credit: money(voucherCreditCents("big")),
                  })}
                </p>
              </div>
            </div>
          </div>
        </section>

        {/* HOW IT WORKS (ink, MESITA-6810): the money's path in three steps,
            the numbers from config, before the sections that detail it. */}
        <section className="bg-[#141414] text-white">
          <div className="mx-auto w-full max-w-[1360px] px-5 py-16 min-[700px]:px-10 min-[700px]:py-24">
            <p
              className="text-sm font-bold tracking-[0.08em] uppercase"
              style={{ color: "var(--brand-pink-400)" }}
            >
              {k("how.eyebrow")}
            </p>
            <h2 className="mt-3 text-[34px] leading-[1.05] font-extrabold tracking-[-0.035em] text-balance min-[700px]:text-[52px]">
              {k("how.title")}
            </h2>
            <ol className="mt-12 grid gap-4 min-[860px]:grid-cols-3 min-[860px]:gap-5">
              {steps.map((step, i) => (
                <li
                  key={step.name}
                  className="flex flex-col rounded-[16px] border border-white/10 bg-white/[0.05] p-6 min-[700px]:p-8"
                >
                  <span className="flex items-center gap-3">
                    <span
                      aria-hidden
                      className="flex size-11 shrink-0 items-center justify-center rounded-full text-lg font-extrabold text-white"
                      style={{ background: PINK }}
                    >
                      {i + 1}
                    </span>
                    <span
                      aria-hidden
                      className="h-px flex-1 bg-gradient-to-r from-white/25 to-transparent"
                    />
                  </span>
                  <span className="mt-6 text-[24px] leading-[1.15] font-extrabold tracking-[-0.02em]">
                    {step.name}
                  </span>
                  <span className="mt-2.5 text-[17px] leading-[1.5] text-white/70">
                    {step.line}
                  </span>
                </li>
              ))}
            </ol>
          </div>
        </section>
        {/* BUSINESS SOLUTIONS (grey): the two things Mesita does for a place. */}
        <Band id="solutions" grey>
          <Head title={k("solutions.title")} lede={k("solutions.lede")} />
          <div className="mt-12 grid gap-6 min-[860px]:grid-cols-2">
            <Solution
              emoji="📍"
              name={k("solutions.discovery.name")}
              line={k("solutions.discovery.line")}
              items={[
                k("solutions.discovery.items.catalog"),
                k("solutions.discovery.items.profile"),
                k("solutions.discovery.items.premier"),
              ]}
              chips={[
                k("solutions.discovery.chips.profile"),
                k("solutions.discovery.chips.premier"),
              ]}
              color={INK}
              lineColor="#d4d4d4"
            />
            <Solution
              emoji="💸"
              name={k("solutions.prepaid.name")}
              line={k("solutions.prepaid.line")}
              items={[
                k("solutions.prepaid.items.regulars"),
                k("solutions.prepaid.items.keep", { keep }),
                k("solutions.prepaid.items.repay"),
                k("solutions.prepaid.items.cap"),
              ]}
              chips={[
                k("mechanisms.vouchers.name"),
                ...(BIDS_ON ? [k("mechanisms.bids.name")] : []),
                k("mechanisms.gifts.name"),
              ]}
              color="#e10069"
              lineColor="#ffe0ee"
            />
          </div>
        </Band>

        {/* CREDIT MECHANISMS (white): how credit reaches a guest. */}
        <Band id="mechanisms">
          <Head
            title={k("mechanisms.title")}
            lede={k(BIDS_ON ? "mechanisms.ledeBids" : "mechanisms.lede")}
          />
          <div
            className={`mt-12 grid gap-6 ${BIDS_ON ? "min-[1000px]:grid-cols-3" : "min-[1000px]:grid-cols-2"}`}
          >
            <Mechanism
              emoji="🎟️"
              name={k("mechanisms.vouchers.name")}
              tag={k("mechanisms.vouchers.tag")}
              line={k("mechanisms.vouchers.line")}
              body={voucherBody}
            />
            {BIDS_ON ? (
              <Mechanism
                emoji="🙋"
                name={k("mechanisms.bids.name")}
                tag={k("mechanisms.bids.tag")}
                line={k("mechanisms.bids.line")}
                body={bidBody}
              />
            ) : null}
            <Mechanism
              emoji="🎁"
              name={k("mechanisms.gifts.name")}
              tag={k("mechanisms.gifts.tag")}
              line={k("mechanisms.gifts.line")}
              body={k("mechanisms.gifts.body")}
            />
          </div>
        </Band>

        {/* BUSINESS MODULES (grey): the console, Monitor and Manage. */}
        <Band id="modules" grey>
          <Head title={k("modules.title")} lede={k("modules.lede")} />
          <div className="mt-12 grid gap-6 min-[1000px]:grid-cols-[3fr_2fr]">
            <Modules
              wide
              name={k("modules.monitor.name")}
              tag={k("modules.monitor.tag")}
              modules={modules("modules.monitor", monitor)}
            />
            <Modules
              wide={false}
              name={k("modules.manage.name")}
              tag={k("modules.manage.tag")}
              modules={modules("modules.manage", [
                ["profile", "🪪"],
                ["premier", "⭐"],
                ["payments", "💳"],
                ["general", "⚙️"],
              ])}
            />
          </div>
        </Band>

        {/* BUSINESS PRICING (white): Business Free and Business Premier. */}
        <Band id="pricing">
          <Head title={k("pricing.title")} lede={k("pricing.lede")} />
          <div className="mt-12 grid gap-6 min-[860px]:grid-cols-2">
            <Plan
              name={k("pricing.free.name")}
              tag={k("pricing.free.tag")}
              price={k("pricing.free.price")}
              note={k(BIDS_ON ? "pricing.free.noteBids" : "pricing.free.note", {
                fee,
                bidFee,
              })}
              items={[
                k("pricing.free.items.profile"),
                k(
                  BIDS_ON
                    ? "pricing.free.items.creditBids"
                    : "pricing.free.items.credit",
                ),
                k("pricing.free.items.console"),
                k("pricing.free.items.payouts"),
              ]}
              cta={k("pricing.free.cta")}
            />
            <Plan
              dark
              name={k("pricing.premier.name")}
              tag={k("pricing.premier.tag")}
              price={premier}
              per={k("pricing.premier.per")}
              note={k("pricing.premier.note")}
              items={[
                k("pricing.premier.items.everything"),
                k("pricing.premier.items.higher"),
              ]}
              cta={k("pricing.premier.cta")}
            />
          </div>
        </Band>

        {/* THE APP (grey): the QR in the pink box, the live stores beside it. */}
        <Band
          id="app"
          grey
          className="flex flex-col gap-8 min-[1000px]:flex-row min-[1000px]:items-center min-[1000px]:justify-between min-[1000px]:gap-16"
        >
          <div className="min-w-0 min-[1000px]:flex-1">
            <Head
              title={k("app.title")}
              lede={k(LIVE_STORES.length > 0 ? "app.line" : "app.lineScan")}
            />
          </div>
          <div
            className="flex flex-col items-center justify-center gap-8 rounded-[12px] p-8 min-[700px]:flex-row min-[700px]:p-12 min-[1000px]:w-[560px] min-[1000px]:shrink-0"
            style={{ background: PINK }}
          >
            <AppQr size={176} className="rounded-xl border-0 p-5" />
            {LIVE_STORES.length > 0 ? (
              <div className="flex flex-col gap-3">
                {LIVE_STORES.map((store) => (
                  <a
                    key={store.id}
                    href={store.href}
                    className="inline-flex h-16 items-center justify-center rounded-xl px-5 text-[17px] font-bold whitespace-nowrap text-white"
                    style={{ background: INK }}
                  >
                    {t(`guest.apps.${store.id}`)}
                  </a>
                ))}
              </div>
            ) : null}
          </div>
        </Band>

        {/* CLOSE (white): an ink card, the last door in pink. */}
        <Band>
          <div
            className="flex flex-col items-start gap-8 rounded-[12px] px-7 py-9 text-white min-[700px]:p-16 min-[860px]:flex-row min-[860px]:items-center min-[860px]:justify-between"
            style={{ background: INK }}
          >
            <div>
              <h2 className="text-[36px] leading-[1.05] font-extrabold tracking-[-0.035em] min-[700px]:text-[56px]">
                {k("close.title")}
              </h2>
              <p className="mt-3.5 text-xl text-[#d4d4d4]">{k("close.line")}</p>
            </div>
            <a
              href={BUSINESS_URL}
              className="inline-flex h-16 shrink-0 items-center rounded-full px-9 text-[19px] font-bold text-white transition hover:opacity-90"
              style={{ background: PINK }}
            >
              {k("close.claim")}
            </a>
          </div>
        </Band>
      </main>
    </div>
  );
}
