"use client";

import { ArrowLeft } from "lucide-react";
import Link from "next/link";
import { useT } from "@/i18n/useT";
import { BID_BONUS, bidFallMinutes, mxn, pct, VOUCHERS } from "@/lib/credit-terms";
import { PhoneMesitaHeader } from "../BrandHeader";

// /investors/thesis, THE MESITA THESIS (MESITA-7553, Pato 2026-12-20: "a 1000
// words thesis of what is mesita", "bids credits centric", "in kind capital").
// One reading column of plain paragraphs under seven headings. The voucher
// and bid numbers come from the credit twins (lib/credit-terms.ts), never
// typed into the words. No traction, forecast or round, as on /investors.

const E = "guest.apps.investors.essay";

const SECTIONS: { key: string; paras: number }[] = [
  { key: "seats", paras: 2 },
  { key: "market", paras: 2 },
  { key: "capital", paras: 2 },
  { key: "credits", paras: 3 },
  { key: "bids", paras: 3 },
  { key: "find", paras: 1 },
  { key: "test", paras: 3 },
];

export function ThesisEssay() {
  const t = useT();
  const vars = {
    small: mxn(VOUCHERS.small.price_cents),
    smallBonus: pct(VOUCHERS.small.bonus_bps),
    big: mxn(VOUCHERS.big.price_cents),
    bigBonus: pct(VOUCHERS.big.bonus_bps),
    bidStart: pct(BID_BONUS.start_bps),
    bidFloor: pct(BID_BONUS.floor_bps),
    bidMinutes: bidFallMinutes(),
  };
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
          {t(`${E}.claim`)}
        </p>
        {SECTIONS.map(({ key, paras }) => (
          <section key={key} className="mt-10 border-t border-[#e6e3e7] pt-6">
            <h2 className="text-[21px] leading-tight font-bold tracking-[-0.02em] text-[#191116] md:text-[24px]">
              {t(`${E}.${key}.h`)}
            </h2>
            {Array.from({ length: paras }, (_, i) => (
              <p key={i} className="mt-4 text-[16.5px] leading-[1.65] text-pretty text-[#3a3238] md:text-[18px]">
                {t(`${E}.${key}.p${i + 1}`, vars)}
              </p>
            ))}
          </section>
        ))}
      </article>
    </main>
  );
}
