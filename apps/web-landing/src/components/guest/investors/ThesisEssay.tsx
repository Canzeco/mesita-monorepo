"use client";

import { ArrowLeft } from "lucide-react";
import Link from "next/link";
import type { ReactNode } from "react";
import { useT } from "@/i18n/useT";
import {
  BID_AMOUNTS_CENTS,
  BID_BONUS,
  VOUCHERS,
  bidMinutes,
  mxn,
  pct,
} from "@/lib/credit-terms";
import { MESITA_FEE_BPS } from "@/lib/platform-prices";
import { PhoneMesitaHeader } from "../BrandHeader";
import { BidsFigure, HoursFigure, LostFigure } from "./ThesisFigures";

// /investors/thesis, THE MESITA THESIS (MESITA-7553), the long version since
// MESITA-7716 (Pato, 2026-12-22: "put the long draft live with your
// changes"). One argument in eleven titled sections, then three sections of
// rows. The page opens with the thesis line, the same one /investors and For
// Businesses carry. The argument: fixed costs and a seat that cannot be
// stored; one price for every hour (the deadweight loss, two diagrams); why a
// restaurant cannot lower its price; Mesita's three layers; liquidity from
// vouchers and customers from bids, said apart; why a bid is an auction (one
// diagram); one bid worked in an empty hour and a full one; Mesita Capital
// (the key says resale), said as not available and not funded; who has done part of it; how Mesita earns; where it
// goes. Then How it could be wrong, Why it matters and How Mesita behaves.
// Every number is the server's through its twin: the vouchers' and bids'
// bonuses, the minutes a bid lives and the Small Bid of the worked example
// (lib/credit-terms.ts), the fee (lib/platform-prices.ts). The example's food
// cost, a third of the menu price, is an illustration and the text says so.

const I = "guest.apps.investors";
const E = `${I}.essay`;
const P = "mt-6 text-[17px] leading-[1.65] text-pretty text-ds-muted";
const H2 =
  "text-ds-ink text-[26px] leading-[1.1] font-bold tracking-[-0.03em] text-balance md:text-[30px]";

// The worked example is the Small Bid: what the guest pays, the food the
// place then owes at menu prices, and that food's cost at a third of the menu.
const BID = BID_AMOUNTS_CENTS[0];
const FOOD = BID + (BID * BID_BONUS.small_bonus_bps) / 10_000;
const COST = Math.round(FOOD / 300) * 100;
const VARS = {
  vSmall: pct(VOUCHERS.small.bonus_bps),
  vBig: pct(VOUCHERS.big.bonus_bps),
  small: pct(BID_BONUS.small_bonus_bps),
  big: pct(BID_BONUS.big_bonus_bps),
  minutes: String(bidMinutes()),
  fee: pct(MESITA_FEE_BPS.voucher),
  bid: mxn(BID),
  food: mxn(FOOD),
  cost: mxn(COST),
  gain: mxn(BID - COST),
  margin: mxn(FOOD - COST),
};

// The argument, in order: a section's key, how many paragraphs it has, and
// the diagrams that close it.
const SECTIONS: { key: string; paras: number; figures?: ReactNode }[] = [
  { key: "costs", paras: 3 },
  {
    key: "price",
    paras: 2,
    figures: (
      <>
        <HoursFigure />
        <LostFigure />
      </>
    ),
  },
  { key: "lower", paras: 3 },
  { key: "does", paras: 5 },
  { key: "guests", paras: 5 },
  { key: "two", paras: 4 },
  { key: "auction", paras: 5, figures: <BidsFigure /> },
  { key: "sale", paras: 2 },
  { key: "resale", paras: 7 },
  { key: "others", paras: 2 },
  { key: "earns", paras: 1 },
  { key: "future", paras: 1 },
];

// The three sections of rows that close the page. Risks (MESITA-7716): what
// would break the thesis, each with its defence or the admission that there
// is none. Impact (Pato, MESITA-7686: "este toque de sustainability"): three
// effects said as mechanisms, and a note that none is measured. Conduct
// (Pato, MESITA-7688: "por qué vamos a hacer las cosas bien"): four rules,
// each a fact of the product today.
const ROWS: { key: string; rows: readonly string[]; note?: boolean }[] = [
  {
    key: "risks",
    rows: [
      "regulars",
      "menus",
      "slow",
      "busy",
      "oversell",
      "closes",
      "fixed",
      "discovery",
    ],
  },
  { key: "impact", rows: ["last", "waste", "reach"], note: true },
  { key: "conduct", rows: ["money", "fee", "decides", "expire"] },
];

export function ThesisEssay() {
  const t = useT();
  return (
    <main
      className="guest-web bg-ds-paper text-ds-ink min-h-full pb-24"
      data-guest-investors-thesis
    >
      <PhoneMesitaHeader className="md:hidden" />
      <article className="mx-auto w-full max-w-[720px] px-5 pt-8 md:px-8 md:pt-12">
        <Link
          href="/investors"
          className="text-ds-muted hover:text-ds-ink inline-flex items-center gap-2 text-[15px] font-semibold"
        >
          <ArrowLeft aria-hidden className="size-4" strokeWidth={2.4} />
          {t(`${E}.back`)}
        </Link>
        <p className="text-ds-muted mt-8 text-[13px] leading-[18px] font-semibold tracking-[0.05em] uppercase">
          {t(`${E}.title`)}
        </p>
        <h1 className="text-ds-ink mt-3 text-[34px] leading-[1.04] font-bold tracking-[-0.04em] text-balance md:text-[44px]">
          {t(`${I}.thesis.line`)}
        </h1>
        <p className="text-ds-ink mt-5 text-[20px] leading-[1.45] font-semibold text-pretty md:text-[22px]">
          {t(`${E}.hook`)}
        </p>

        {SECTIONS.map(({ key, paras, figures }) => (
          <section key={key} className="mt-12" data-thesis-section={key}>
            <h2 className={H2}>{t(`${E}.s.${key}.title`)}</h2>
            {Array.from({ length: paras }, (_, i) => (
              <p key={i} className={P}>
                {t(`${E}.s.${key}.p${i + 1}`, VARS)}
              </p>
            ))}
            {figures}
          </section>
        ))}

        {ROWS.map(({ key, rows, note }, at) => (
          <section
            key={key}
            className="border-ds-separator mt-14 border-t pt-10"
            data-thesis-rows={key}
          >
            <h2 className={H2}>{t(`${E}.${key}.title`)}</h2>
            <p className={P}>{t(`${E}.${key}.lead`)}</p>
            {/* The next section opens with its own rule, so only a list
                with a note under it, or the last one, closes with a rule. */}
            <dl
              className={`border-ds-separator mt-8 ${note || at === ROWS.length - 1 ? "border-b" : ""}`}
            >
              {rows.map((row) => (
                <div
                  key={row}
                  className="border-ds-separator grid gap-1 border-t py-5 sm:grid-cols-[200px_minmax(0,1fr)] sm:gap-6"
                >
                  <dt className="text-ds-ink text-[17px] leading-[1.35] font-bold">
                    {t(`${E}.${key}.${row}.name`)}
                  </dt>
                  <dd className="text-ds-muted text-[17px] leading-[1.55] text-pretty">
                    {t(`${E}.${key}.${row}.say`, VARS)}
                  </dd>
                </div>
              ))}
            </dl>
            {note ? (
              <p className="text-ds-muted pt-5 text-[15px] leading-[1.5]">
                {t(`${E}.${key}.note`)}
              </p>
            ) : null}
          </section>
        ))}
      </article>
    </main>
  );
}
