"use client";

import { ArrowLeft } from "lucide-react";
import Link from "next/link";
import { useT } from "@/i18n/useT";
import { pct } from "@/lib/credit-terms";
import { MESITA_FEE_BPS } from "@/lib/platform-prices";
import { PhoneMesitaHeader } from "../BrandHeader";

// /investors/thesis, THE MESITA THESIS (MESITA-7553). Since version 8.0
// (MESITA-8104, Pato, 2026-12-28: "I think we need two thesis. One for why
// prepayments and the other for GTM") it is two theses, the text of
// thesis/thesis.md: the first says why a place should be prepaid, the second
// how Mesita gets there, in four crusades. /investors prints both from the
// same keys, so the two pages cannot say different things. The fee in the text is the server's (lib/platform-prices.ts); the
// other figures are Pato's own words.

const I = "guest.apps.investors";
const E = `${I}.essay`;

type Part = {
  part: string;
  /** False for the paragraphs that follow the opening with no heading. */
  titled: boolean;
  paragraphs: readonly string[];
};

/** The first thesis's parts and their paragraphs, in order; /investors draws
 *  them too, and the second's. */
export const THESIS_PARTS: readonly Part[] = [
  { part: "problems", titled: true, paragraphs: ["p1", "p2", "p3"] },
  { part: "solution", titled: true, paragraphs: ["p1", "p2", "p3"] },
  { part: "product", titled: true, paragraphs: ["p1", "p2", "p3", "p4", "p5"] },
  { part: "outcome", titled: true, paragraphs: ["p1", "p2"] },
];

/** The second thesis: two paragraphs on why marketplaces fail, the four
 *  crusades, and the outcome. */
export const STRATEGY_PARTS: readonly Part[] = [
  { part: "market", titled: false, paragraphs: ["p1", "p2"] },
  { part: "first", titled: true, paragraphs: ["p1", "p2", "p3", "p4"] },
  { part: "second", titled: true, paragraphs: ["p1", "p2", "p3", "p4"] },
  { part: "third", titled: true, paragraphs: ["p1", "p2", "p3", "p4"] },
  { part: "fourth", titled: true, paragraphs: ["p1", "p2"] },
  { part: "outcome", titled: true, paragraphs: ["p1", "p2"] },
];

/** What the texts interpolate: Mesita's fee on a prepayment. */
export const THESIS_VALUES = { fee: pct(MESITA_FEE_BPS.voucher) };

// The two ways a place is prepaid are names, the same in both languages. Each
// is bold in the paragraph that introduces it and plain after that.
const INTRODUCES: Record<string, string> = {
  "thesis.product.p4": "Consumer Prepayments",
  "thesis.product.p5": "Mesita Capital Prepayments",
};

/** One paragraph's words, `at` being its key under investors
 *  ("thesis.product.p4"). The text is plain, so an admin override stays
 *  plain; the page makes the name bold, the first time the paragraph says
 *  it. */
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

function Thesis({
  id,
  eyebrow,
  parts,
  first,
}: {
  id: "thesis" | "strategy";
  eyebrow: string;
  parts: readonly Part[];
  first: boolean;
}) {
  const t = useT();
  const Title = first ? "h1" : "h2";
  return (
    <section
      id={id}
      className={
        first ? "mt-8" : "border-ds-border mt-20 scroll-mt-16 border-t pt-16"
      }
      data-thesis={id}
    >
      <p className="text-ds-muted text-[13px] leading-[18px] font-semibold tracking-[0.05em] uppercase">
        {eyebrow}
      </p>
      <Title className="text-ds-ink mt-3 text-[34px] leading-[1.04] font-bold tracking-[-0.04em] text-balance md:text-[44px]">
        {t(`${I}.${id}.title`)}
      </Title>

      <p
        className="text-ds-ink mt-8 text-[19px] leading-[1.55] font-medium text-pretty md:text-[21px]"
        data-thesis-lede
      >
        {t(`${I}.${id}.lede`)}
      </p>

      {parts.map(({ part, titled, paragraphs }) => (
        <section
          key={part}
          className={titled ? "mt-12" : "mt-6"}
          data-thesis-part={part}
        >
          {titled ? (
            <h3 className="text-ds-ink text-[26px] leading-[1.1] font-bold tracking-[-0.03em] text-balance md:text-[30px]">
              {t(`${I}.${id}.${part}.title`)}
            </h3>
          ) : null}
          <div className={`flex flex-col gap-6 ${titled ? "mt-6" : ""}`}>
            {paragraphs.map((p) => (
              <p
                key={p}
                className="text-ds-muted text-[17px] leading-[1.65] text-pretty"
              >
                <ThesisWords
                  at={`${id}.${part}.${p}`}
                  text={t(`${I}.${id}.${part}.${p}`, THESIS_VALUES)}
                />
              </p>
            ))}
          </div>
        </section>
      ))}
    </section>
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
        <Thesis
          id="thesis"
          eyebrow={t(`${E}.first`)}
          parts={THESIS_PARTS}
          first
        />
        <Thesis
          id="strategy"
          eyebrow={t(`${E}.second`)}
          parts={STRATEGY_PARTS}
          first={false}
        />
      </article>
    </main>
  );
}
