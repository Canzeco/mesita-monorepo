"use client";

import { ArrowLeft } from "lucide-react";
import Link from "next/link";
import type { ReactNode } from "react";
import { useT } from "@/i18n/useT";
import { BID_BONUS, VOUCHERS, pct } from "@/lib/credit-terms";
import { PhoneMesitaHeader } from "../BrandHeader";
import { HoursFigure, LostFigure } from "./ThesisFigures";

// /investors/thesis, THE MESITA THESIS (MESITA-7553), in three rings since
// MESITA-7790 (Pato, 2026-12-24: "The three rings: Why (core), How (middle),
// What (outer)", then "more concise, few stats, just the big picture fast").
// It is the text of thesis/thesis.md, version 3.1 (MESITA-7795, Pato,
// 2026-12-25: "Save as 3.1"): the line as the title, both sides' lines under
// it, then Why, How, What and what would prove it wrong. Each paragraph is a
// bold lead and its text (essay.rings.<ring>.p<n>.{lead,text}); Why ends on
// one bold line of its own (close), then on the two diagrams of one menu price
// over every hour. The last ring is a list of bold lines (b<n>) and one plain
// line under it (note).
// The four bonuses are the server's through its twin (lib/credit-terms.ts).

const I = "guest.apps.investors";
const E = `${I}.essay`;
const P = "mt-6 text-[17px] leading-[1.65] text-pretty text-ds-muted";
const H2 =
  "text-ds-ink text-[26px] leading-[1.1] font-bold tracking-[-0.03em] text-balance md:text-[30px]";

const VARS = {
  vSmall: pct(VOUCHERS.small.bonus_bps),
  vBig: pct(VOUCHERS.big.bonus_bps),
  small: pct(BID_BONUS.small_bonus_bps),
  big: pct(BID_BONUS.big_bonus_bps),
};

// The rings, from the inside out: a ring's key, how many paragraphs it has,
// and the diagrams that close it.
const RINGS: {
  key: string;
  paras: number;
  close?: boolean;
  points?: number;
  note?: boolean;
  figures?: ReactNode;
}[] = [
  {
    key: "why",
    paras: 3,
    close: true,
    figures: (
      <>
        <HoursFigure />
        <LostFigure />
      </>
    ),
  },
  { key: "how", paras: 9 },
  { key: "what", paras: 5 },
  { key: "wrong", paras: 0, points: 4, note: true },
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

        {RINGS.map(({ key, paras, close, points, note, figures }) => (
          <section key={key} className="mt-12" data-thesis-ring={key}>
            <h2 className={H2}>{t(`${E}.rings.${key}.title`)}</h2>
            {Array.from({ length: paras }, (_, i) => (
              <p key={i} className={P}>
                <strong className="text-ds-ink font-bold">
                  {t(`${E}.rings.${key}.p${i + 1}.lead`)}
                </strong>{" "}
                {t(`${E}.rings.${key}.p${i + 1}.text`, VARS)}
              </p>
            ))}
            {close ? (
              <p className={`${P} text-ds-ink font-bold`}>
                {t(`${E}.rings.${key}.close`)}
              </p>
            ) : null}
            {points ? (
              <ul className="mt-6 list-disc space-y-3 pl-5">
                {Array.from({ length: points }, (_, i) => (
                  <li
                    key={i}
                    className="text-ds-ink text-[17px] leading-[1.65] font-bold text-pretty"
                  >
                    {t(`${E}.rings.${key}.b${i + 1}`)}
                  </li>
                ))}
              </ul>
            ) : null}
            {note ? <p className={P}>{t(`${E}.rings.${key}.note`)}</p> : null}
            {figures}
          </section>
        ))}
      </article>
    </main>
  );
}
