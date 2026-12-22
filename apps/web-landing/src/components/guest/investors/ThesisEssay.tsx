"use client";

import { ArrowLeft } from "lucide-react";
import Link from "next/link";
import { useT } from "@/i18n/useT";
import { BID_BONUS, bidFallMinutes, pct } from "@/lib/credit-terms";
import { MESITA_FEE_BPS } from "@/lib/platform-prices";
import { PhoneMesitaHeader } from "../BrandHeader";
import { BidsFigure, HoursFigure, LostFigure } from "./ThesisFigures";

// /investors/thesis, THE MESITA THESIS (MESITA-7553, 7555), rewritten in
// MESITA-7648 (Pato 2026-12-21: "now rethink the thesis", "Write it"): Mesita
// as the wholesaler of restaurant meals. A hook, five short paragraphs and
// three diagrams: the inefficiency, selling ahead and bidding (live), Mesita
// buying the meals itself (said as being built: it is not in the product),
// discovery as what sells them, the fee and how advances are funded.
// The bid bonus (start, floor, minutes) is the server's bid_config through its
// twin in lib/credit-terms.ts; the fee is the twin's (lib/platform-prices.ts).

const E = "guest.apps.investors.essay";
const P =
  "mt-6 text-[17px] leading-[1.65] text-pretty text-ds-muted md:text-[17px]";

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
        <h1 className="text-ds-ink mt-5 text-[34px] leading-[1.02] font-bold tracking-[-0.04em] md:text-[44px]">
          {t(`${E}.title`)}
        </h1>
        <p className="text-ds-ink mt-5 text-[20px] leading-[1.45] font-semibold text-pretty md:text-[22px]">
          {t(`${E}.hook`)}
        </p>
        <p className={P}>{t(`${E}.p1`)}</p>
        <HoursFigure />
        <LostFigure />
        <p className={P}>
          {t(`${E}.p2`, {
            start: pct(BID_BONUS.start_bps),
            floor: pct(BID_BONUS.floor_bps),
            minutes: String(bidFallMinutes()),
          })}
        </p>
        <BidsFigure />
        <p className={P}>{t(`${E}.p3`)}</p>
        <p className={P}>{t(`${E}.p4`)}</p>
        <p className={P}>{t(`${E}.p5`, { fee: pct(MESITA_FEE_BPS.voucher) })}</p>
      </article>
    </main>
  );
}
