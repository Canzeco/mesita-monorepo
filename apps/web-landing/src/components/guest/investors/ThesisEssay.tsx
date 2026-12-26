"use client";

import { ArrowLeft } from "lucide-react";
import Link from "next/link";
import { useT } from "@/i18n/useT";
import { PhoneMesitaHeader } from "../BrandHeader";

// /investors/thesis, THE MESITA THESIS (MESITA-7553). It is the text of
// thesis/thesis.md, version 7.0 (MESITA-8025, Pato, 2026-12-26: "this is the
// thesis"): the title, a two-sentence opening, then four parts under their
// headings, Why, How, What and The result. The Thesis section of /investors
// prints the same keys (thesis.title, thesis.lede and, for each part, its
// title and p1 onwards), so the two pages cannot say different things. The
// text names no number, so it reads no price twin, and it has no diagram.

const I = "guest.apps.investors";
const E = `${I}.essay`;

/** The thesis's four parts and their paragraphs, in order; /investors draws
 *  them too. */
export const THESIS_PARTS = [
  { part: "why", paragraphs: ["p1", "p2"] },
  { part: "how", paragraphs: ["p1", "p2"] },
  { part: "what", paragraphs: ["p1", "p2", "p3", "p4"] },
  { part: "result", paragraphs: ["p1"] },
] as const;

// The two ways a place is prepaid are names, the same in both languages. Each
// is bold in the paragraph that introduces it and plain after that.
const INTRODUCES: Record<string, string> = {
  "what.p2": "Consumer Prepayments",
  "what.p3": "Mesita Capital",
};

/** One paragraph's words, `at` being its key under thesis ("what.p2"). The
 *  text is plain, so an admin override stays plain; the page makes the name
 *  bold, the first time the paragraph says it. */
export function ThesisWords({ at, text }: { at: string; text: string }) {
  const name = INTRODUCES[at];
  const i = name ? text.indexOf(name) : -1;
  if (!name || i < 0) return <>{text}</>;
  return (
    <>
      {text.slice(0, i)}
      <strong className="text-ds-ink font-semibold">{name}</strong>
      {text.slice(i + name.length)}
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

        <p
          className="text-ds-ink mt-8 text-[19px] leading-[1.55] font-medium text-pretty md:text-[21px]"
          data-thesis-lede
        >
          {t(`${I}.thesis.lede`)}
        </p>

        {THESIS_PARTS.map(({ part, paragraphs }) => (
          <section key={part} className="mt-12" data-thesis-part={part}>
            <h2 className="text-ds-ink text-[26px] leading-[1.1] font-bold tracking-[-0.03em] text-balance md:text-[30px]">
              {t(`${I}.thesis.${part}.title`)}
            </h2>
            <div className="mt-6 flex flex-col gap-6">
              {paragraphs.map((p) => (
                <p
                  key={p}
                  className="text-ds-muted text-[17px] leading-[1.65] text-pretty"
                >
                  <ThesisWords
                    at={`${part}.${p}`}
                    text={t(`${I}.thesis.${part}.${p}`)}
                  />
                </p>
              ))}
            </div>
          </section>
        ))}
      </article>
    </main>
  );
}
