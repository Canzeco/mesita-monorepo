"use client";

import { ArrowLeft } from "lucide-react";
import Link from "next/link";
import { useT } from "@/i18n/useT";
import { PhoneMesitaHeader } from "../BrandHeader";

// /investors/thesis, THE MESITA THESIS (MESITA-7553). It is the text of
// thesis/thesis.md, version 6.0 (MESITA-8023, Pato, 2026-12-26: "that must be
// the new thesis"): the title, then five paragraphs with no headings between
// them. The Thesis section of /investors prints the same keys (thesis.title
// and thesis.p1 to thesis.p5), so the two pages cannot say different things. The text names no number, so it
// reads no price twin, and it has no diagram.

const I = "guest.apps.investors";
const E = `${I}.essay`;

/** The thesis's five paragraphs, in order; /investors draws them too. */
export const THESIS_PARAGRAPHS = ["p1", "p2", "p3", "p4", "p5"] as const;

// The two ways a place is prepaid are names, the same in both languages.
const NAMES = /(Mesita Consumer Prepayments|Mesita Capital Prepayments)/;

/** One paragraph's words, with the two prepayment names in bold. The text is
 *  plain, so an admin override stays plain; the page makes the names bold. */
export function ThesisWords({ text }: { text: string }) {
  return (
    <>
      {text.split(NAMES).map((piece, i) =>
        i % 2 === 1 ? (
          <strong key={i} className="text-ds-ink font-semibold">
            {piece}
          </strong>
        ) : (
          piece
        ),
      )}
    </>
  );
}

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
          {t(`${I}.thesis.title`)}
        </h1>

        <div className="mt-10 flex flex-col gap-6">
          {THESIS_PARAGRAPHS.map((p) => (
            <p
              key={p}
              className="text-ds-muted text-[17px] leading-[1.65] text-pretty"
              data-thesis-paragraph={p}
            >
              <ThesisWords text={t(`${I}.thesis.${p}`)} />
            </p>
          ))}
        </div>
      </article>
    </main>
  );
}
