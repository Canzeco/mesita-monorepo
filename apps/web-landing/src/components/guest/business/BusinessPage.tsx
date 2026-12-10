"use client";

import Image from "next/image";

import { AppQr } from "@/components/guest/AppQr";
import { BUSINESS_URL } from "@/components/landing/urls";
import { useLocale, useT } from "@/i18n/useT";
import { usd, voucherFeePct, voucherKeepPct } from "@/lib/platform-prices";

// MESITA BUSINESS (MESITA-6614, the "Business page — desktop (1440)" artboard
// of the design canvas; Pato 2026-12-10: "Liquidity that comes with future
// customers"): the page a restaurant, café or bar reads, at /business (/about
// redirects here, 308). It sells liquidity, never "instant": a guest pays
// today for meals later. Ridiculously minimal: if a line is not below, it is
// not on the page.
//
//   top bar      Mesita Business · Claim your place (no nav links)
//   hero         white: headline, lede, "No bank, no loan, no equity.", three
//                grey pills (Restaurants · Cafés · Bars), Claim, the image
//   #what        grey: Value Propositions, three equal columns (Place
//                Discovery · Credit Vouchers · Credit Bids), white tiles
//   #pricing     white: Business Free (#f5f5f5) · Business Premier (ink)
//   #app         grey: Get Mesita on your phone, the QR in a pink box
//   close        white: "Get cash before the meal." · Claim your place
//
// THREE LANGUAGES: every word is a `guest.business.*` key of
// i18n/locales/{en,es-MX,pt-BR}.json. Product and plan names (Mesita
// Business, Place Discovery, Credit Vouchers, Credit Bids, Business Free,
// Business Premier) stay English in every language. Numbers come from config,
// never from the catalog: Premier's price from lib/platform-prices.ts (Pro's
// price; the page never names Pro or Max), the 5% fee and the 95% a place
// keeps from its VOUCHER_FEE_BPS, both twins of the server's.

/** Credit Bids is drawn only while the `bids` flag is on in production
 *  (MESITA-6574). The landing is anonymous and no `consumer-*` read answers
 *  the flag, so, like /pricing's PREMIER_RENEWS, the PR that turns `bids` on
 *  flips this. Off, the Credit Bids column and its Business Free line are
 *  gone. */
export const BIDS_ON = false;

/** The stores the guest app is live in, each with its official badge, unmodified
 *  (Apple's and Google's brand rules). Only a live store is shown: today iOS
 *  is TestFlight and Android an internal draft (apps/mobile STORE_RELEASED is
 *  false), so the list is empty and the QR alone points at mesita.ai/app,
 *  the one link that opens the right store. The PR that releases the app
 *  (J11, MESITA-6443) adds the badge files to public/business/ and the rows. */
type Store = { name: string; href: string; badge: string; width: number };
const LIVE_STORES: readonly Store[] = [];

const INK = "#141414";
const GREY = "#f5f5f5";
const NS = "guest.business";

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
        className={`mx-auto w-full max-w-[1360px] px-6 py-16 lg:px-10 lg:py-24 ${className}`}
      >
        {children}
      </div>
    </section>
  );
}

function H2({ children }: { children: string }) {
  return (
    <h2 className="text-[32px] leading-tight font-extrabold tracking-[-0.025em] md:text-[40px]">
      {children}
    </h2>
  );
}

function ClaimButton({
  children,
  big = false,
}: {
  children: string;
  big?: boolean;
}) {
  return (
    <a
      href={BUSINESS_URL}
      className={`inline-flex shrink-0 items-center rounded-full font-bold text-white transition hover:opacity-90 ${big ? "h-[60px] px-8 text-lg" : "h-11 px-5 text-[15px]"}`}
      style={{ background: INK }}
    >
      {children}
    </a>
  );
}

type Tile = { emoji: string; name: string; line: string };

/** One value proposition: a coloured header card, then white tiles. */
function Column({
  emoji,
  name,
  line,
  color,
  lineColor,
  tiles,
}: {
  emoji: string;
  name: string;
  line: string;
  color: string;
  lineColor: string;
  tiles: Tile[];
}) {
  return (
    <div className="flex flex-col gap-3">
      <div
        className="flex items-center gap-[18px] rounded-[24px] p-7 text-white lg:p-8"
        style={{ background: color }}
      >
        <span className="text-[44px] leading-none" aria-hidden>
          {emoji}
        </span>
        <span className="flex flex-col gap-1.5">
          <span className="text-[28px] leading-tight font-extrabold tracking-[-0.02em] lg:text-[34px]">
            {name}
          </span>
          <span className="text-[17px]" style={{ color: lineColor }}>
            {line}
          </span>
        </span>
      </div>
      {tiles.map((tile) => (
        <div
          key={tile.name}
          className="flex items-center gap-4 rounded-[20px] bg-white px-7 py-[22px]"
        >
          <span className="text-[30px] leading-none" aria-hidden>
            {tile.emoji}
          </span>
          <span className="flex flex-col gap-1">
            <span className="text-xl font-bold">{tile.name}</span>
            <span className="text-[15px] text-[#4a4a4a]">{tile.line}</span>
          </span>
        </div>
      ))}
    </div>
  );
}

function Checklist({
  items,
  dark = false,
}: {
  items: string[];
  dark?: boolean;
}) {
  return (
    <ul
      className={`mt-6 flex flex-col gap-3 border-t pt-6 text-[17px] ${dark ? "border-[#2e2e2e]" : "border-[#e5e5e5]"}`}
    >
      {items.map((item) => (
        <li key={item} className="flex items-baseline gap-2.5">
          <span
            className="font-extrabold"
            style={{ color: dark ? "#00d66f" : "#00a855" }}
            aria-hidden
          >
            ✓
          </span>
          <span>{item}</span>
        </li>
      ))}
    </ul>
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

  const tiles = (base: string, keys: [string, string][], vars = {}): Tile[] =>
    keys.map(([key, emoji]) => ({
      emoji,
      name: k(`${base}.${key}.name`),
      line: k(`${base}.${key}.line`, vars),
    }));

  const segments: [string, string][] = [
    ["restaurants", "🍽️"],
    ["cafes", "☕"],
    ["bars", "🍻"],
  ];

  const freeItems = [
    k("pricing.free.items.profile"),
    k("pricing.free.items.vouchers"),
    ...(BIDS_ON ? [k("pricing.free.items.bids")] : []),
    k("pricing.free.items.gifts"),
    k("pricing.free.items.console"),
    k("pricing.free.items.payouts"),
  ];

  return (
    <div
      className="guest-web min-h-dvh overflow-x-clip bg-white text-[#141414]"
      data-guest-business
    >
      {/* The top bar: the product's name and the one door. */}
      <header
        className="sticky top-0 z-30 flex min-h-[72px] items-center gap-8 px-6 text-white lg:px-10"
        style={{ background: INK }}
      >
        <span className="flex items-center gap-2.5 text-[22px] tracking-[-0.03em] md:text-[26px]">
          <span className="font-extrabold">Mesita</span>
          <span className="font-medium text-[#d4d4d4]">Business</span>
        </span>
        <span className="flex-1" />
        <a
          href={BUSINESS_URL}
          className="inline-flex h-11 items-center rounded-full bg-white px-5 text-[15px] font-bold text-[#141414] transition hover:opacity-90"
        >
          {k("nav.claim")}
        </a>
      </header>

      <main>
        {/* HERO (white): the value proposition beside the image. */}
        <Band className="flex flex-col items-center gap-12 lg:flex-row lg:gap-16 lg:py-[120px]">
          <div className="min-w-0 flex-1">
            <h1 className="text-[44px] leading-none font-extrabold tracking-[-0.04em] md:text-[64px] xl:text-[76px]">
              {k("hero.title")}
            </h1>
            <p className="mt-7 max-w-[600px] text-lg leading-[1.45] text-[#5d5d5d] md:text-[22px]">
              {k("hero.lede")}
            </p>
            <p className="mt-4 text-lg font-semibold">{k("hero.noDebt")}</p>
            <ul className="mt-7 flex flex-wrap gap-2.5">
              {segments.map(([key, emoji]) => (
                <li
                  key={key}
                  className="inline-flex h-11 items-center gap-2 rounded-full px-[18px] text-[17px] font-bold"
                  style={{ background: GREY }}
                >
                  <span className="text-[22px]" aria-hidden>
                    {emoji}
                  </span>
                  {k(`hero.segments.${key}`)}
                </li>
              ))}
            </ul>
            <div className="mt-10">
              <ClaimButton big>{k("hero.claim")}</ClaimButton>
            </div>
          </div>
          <Image
            src="/business/hero.webp"
            alt=""
            width={960}
            height={1200}
            priority
            sizes="(min-width: 1024px) 480px, 100vw"
            className="aspect-[4/5] w-full max-w-[480px] shrink-0 rounded-[28px] object-cover lg:w-[480px]"
          />
        </Band>

        {/* VALUE PROPOSITIONS (grey): three equal columns, white tiles. */}
        <Band id="what" grey>
          <H2>{k("value.title")}</H2>
          <div
            className={`mt-10 grid gap-6 ${BIDS_ON ? "lg:grid-cols-3" : "lg:grid-cols-2"}`}
          >
            <Column
              emoji="📍"
              name={k("value.discovery.name")}
              line={k("value.discovery.line")}
              color={INK}
              lineColor="#d4d4d4"
              tiles={tiles(
                "value.discovery",
                [
                  ["profile", "🪪"],
                  ["premier", "⭐"],
                ],
                { price: premier },
              )}
            />
            <Column
              emoji="🎟️"
              name={k("value.vouchers.name")}
              line={k("value.vouchers.line", { keep })}
              color="#e10069"
              lineColor="#ffe0ee"
              tiles={tiles("value.vouchers", [
                ["small", "💵"],
                ["medium", "💰"],
                ["big", "🏦"],
              ])}
            />
            {BIDS_ON ? (
              <Column
                emoji="🙋"
                name={k("value.bids.name")}
                line={k("value.bids.line")}
                color="#bb0056"
                lineColor="#ffd6e6"
                tiles={tiles(
                  "value.bids",
                  [
                    ["drops", "⏱️"],
                    ["first", "🏁"],
                  ],
                  { keep },
                )}
              />
            ) : null}
          </div>
        </Band>

        {/* PRICING (white): Business Free and Business Premier. */}
        <Band id="pricing">
          <H2>{k("pricing.title")}</H2>
          <div className="mt-10 grid gap-6 md:grid-cols-2">
            <div
              className="rounded-[24px] p-8 md:p-9"
              style={{ background: GREY }}
            >
              <p className="text-xl font-bold">{k("pricing.free.name")}</p>
              <p className="mt-2.5 text-5xl font-extrabold tracking-[-0.03em]">
                {k("pricing.free.price")}
              </p>
              <p className="mt-2.5 text-[17px] text-[#5d5d5d]">
                {k("pricing.free.note", { fee })}
              </p>
              <Checklist items={freeItems} />
            </div>
            <div
              className="rounded-[24px] p-8 text-white md:p-9"
              style={{ background: INK }}
            >
              <p className="text-xl font-bold">{k("pricing.premier.name")}</p>
              <p className="mt-2.5 text-5xl font-extrabold tracking-[-0.03em]">
                {premier}{" "}
                <span className="text-xl font-semibold text-[#a3a3a3]">
                  {k("pricing.premier.per")}
                </span>
              </p>
              <p className="mt-2.5 text-[17px] text-[#a3a3a3]">
                {k("pricing.premier.note")}
              </p>
              <Checklist
                dark
                items={[
                  k("pricing.premier.items.everything"),
                  k("pricing.premier.items.higher"),
                ]}
              />
            </div>
          </div>
        </Band>

        {/* THE APP (grey): the QR on top in the pink box, the live stores'
            official badges under it. */}
        <Band
          id="app"
          grey
          className="flex flex-col gap-10 lg:flex-row lg:items-center lg:justify-between lg:gap-12"
        >
          <div>
            <H2>{k("app.title")}</H2>
            <p className="mt-4 text-xl text-[#5d5d5d]">
              {k(LIVE_STORES.length > 0 ? "app.line" : "app.lineScan")}
            </p>
          </div>
          <div
            className="flex w-full flex-col items-center gap-6 rounded-[28px] p-10 lg:w-[600px] lg:shrink-0 lg:p-14"
            style={{ background: "#fb2b7b" }}
          >
            <AppQr className="rounded-[20px] p-4" />
            {LIVE_STORES.length > 0 ? (
              <div className="flex flex-wrap justify-center gap-3">
                {LIVE_STORES.map((store) => (
                  <a key={store.name} href={store.href}>
                    <Image
                      src={store.badge}
                      alt={store.name}
                      width={store.width}
                      height={60}
                      className="h-[60px] w-auto"
                    />
                  </a>
                ))}
              </div>
            ) : null}
          </div>
        </Band>

        {/* CLOSE (white). */}
        <Band className="flex flex-col items-start gap-6 md:flex-row md:items-center md:justify-between">
          <h2 className="text-[36px] leading-tight font-extrabold tracking-[-0.03em] md:text-5xl">
            {k("close.title")}
          </h2>
          <ClaimButton big>{k("close.claim")}</ClaimButton>
        </Band>
      </main>
    </div>
  );
}
