"use client";

import { ArrowLeft } from "lucide-react";
import Link from "next/link";
import { useT } from "@/i18n/useT";
import { PhoneMesitaHeader } from "../BrandHeader";

// /investors/thesis, THE MESITA THESIS (MESITA-7553). It is the text of
// thesis/thesis.md, version 4.0 (MESITA-8007, Pato, 2026-12-25: "save that as
// new thesis", "just write mini thesis there for investors"): the title, then
// Why, How and What, one paragraph each. The Thesis section of /investors
// prints the same keys (thesis.title and thesis.<part>.{title,text}), so the
// two pages cannot say different things. The text names no number, so it
// reads no price twin, and it has no diagram.

const I = "guest.apps.investors";
const E = `${I}.essay`;

/** The thesis's three paragraphs, in order; /investors draws them too. */
export const THESIS_PARTS = ["why", "how", "what"] as const;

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

        {THESIS_PARTS.map((part) => (
          <section key={part} className="mt-12" data-thesis-part={part}>
            <h2 className="text-ds-ink text-[26px] leading-[1.1] font-bold tracking-[-0.03em] text-balance md:text-[30px]">
              {t(`${I}.thesis.${part}.title`)}
            </h2>
            <p className="text-ds-muted mt-6 text-[17px] leading-[1.65] text-pretty">
              {t(`${I}.thesis.${part}.text`)}
            </p>
          </section>
        ))}
      </article>
    </main>
  );
}
