"use client";

import { ArrowLeft } from "lucide-react";
import Link from "next/link";
import { useT } from "@/i18n/useT";
import { BID_BONUS, bidFallMinutes, pct } from "@/lib/credit-terms";
import { MESITA_FEE_BPS } from "@/lib/platform-prices";
import { PhoneMesitaHeader } from "../BrandHeader";
import { BidsFigure, HoursFigure, LostFigure } from "./ThesisFigures";

// /investors/thesis, THE MESITA THESIS (MESITA-7553, 7555, Pato 2026-12-20:
// "more concise", "better hook", "Dynamic Pricing. market inefficiency. Bid
// credits. discovery and prepayments is the infrastructure"). A hook, four
// short paragraphs and three diagrams: the inefficiency, dynamic pricing as
// the mechanism, Bid Credits as the way, the infrastructure underneath.
// The bid bonus (start, floor, minutes) is the server's bid_config through its
// twin in lib/credit-terms.ts, live for the MVP (MESITA-7600); the fee is the
// twin's (lib/platform-prices.ts).

const E = "guest.apps.investors.essay";
const P = "mt-6 text-[16.5px] leading-[1.65] text-pretty text-[#3a3238] md:text-[18px]";

export function ThesisEssay() {
  const t = useT();
  return (
    <main className="guest-web min-h-full bg-white pb-24 text-[#141414]" data-guest-investors-thesis>
      <PhoneMesitaHeader className="md:hidden" />
      <article className="mx-auto w-full max-w-[720px] px-5 pt-7 md:px-8 md:pt-12">
        <Link
          href="/investors"
          className="inline-flex items-center gap-1.5 text-[15px] font-semibold text-[#6b6068] hover:text-[#191116]"
        >
          <ArrowLeft aria-hidden className="size-4" strokeWidth={2.4} />
          {t(`${E}.back`)}
        </Link>
        <h1 className="mt-5 text-[34px] leading-[1.02] font-bold tracking-[-0.04em] text-[#191116] md:text-[48px]">
          {t(`${E}.title`)}
        </h1>
        <p className="mt-5 text-[19px] leading-[1.45] font-semibold text-pretty text-[#191116] md:text-[22px]">
          {t(`${E}.hook`)}
        </p>
        <p className={P}>{t(`${E}.p1`)}</p>
        <HoursFigure />
        <LostFigure />
        <p className={P}>{t(`${E}.p2`)}</p>
        <p className={P}>{t(`${E}.p3`, {
            start: pct(BID_BONUS.start_bps),
            floor: pct(BID_BONUS.floor_bps),
            minutes: String(bidFallMinutes()),
          })}</p>
        <BidsFigure />
        <p className={P}>{t(`${E}.p4`, { fee: pct(MESITA_FEE_BPS.bid) })}</p>
      </article>
    </main>
  );
}
