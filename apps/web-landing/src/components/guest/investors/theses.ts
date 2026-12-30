import type { useT } from "@/i18n/useT";

// THE MESITA THESIS (MESITA-7553), the text of thesis/thesis.md: one thesis,
// "Independent restaurants need a prepayment platform." (Thesis 9.0, Pato,
// 2026-12-29, MESITA-8143). It was one thesis in two parts until then; part
// two, the go-to-market, is thesis/go-to-market.md and is not printed. The
// text states no figure, so nothing here reads a price.

export const THESIS_HREF = "/investors/thesis";

const I = "guest.apps.investors";

type Part = {
  part: string;
  paragraphs: readonly string[];
  /** Paragraphs that open on a name ("Cashflow.", "Prepaid Cards."): the
   *  page prints that first sentence in bold. */
  named?: readonly string[];
};

/** The headings under the opening, in the order they are read. */
export const PARTS: readonly Part[] = [
  { part: "problem", paragraphs: ["p1", "p2"] },
  {
    part: "why",
    paragraphs: ["p1", "p2", "p3", "p4"],
    named: ["p2", "p3", "p4"],
  },
  { part: "credits", paragraphs: ["p1"] },
  { part: "prepays", paragraphs: ["p1"] },
  { part: "trust", paragraphs: ["p1"] },
  { part: "alone", paragraphs: ["p1"] },
  {
    part: "built",
    paragraphs: ["p1", "p2", "p3", "p4"],
    named: ["p2", "p3", "p4"],
  },
  { part: "earns", paragraphs: ["p1"] },
  { part: "conclusion", paragraphs: ["p1"] },
];

type T = ReturnType<typeof useT>;

/** One paragraph's words. */
export function paragraph(t: T, part: string, p: string): string {
  return t(`${I}.thesis.${part}.${p}`);
}

const WORDS_A_MINUTE = 230;

/** How long the thesis takes to read, counted from its words. */
export function readingTime(t: T): string {
  const words = [
    t(`${I}.essay.line`),
    t(`${I}.thesis.lede`),
    ...PARTS.flatMap(({ part, paragraphs }) =>
      paragraphs.map((p) => paragraph(t, part, p)),
    ),
  ]
    .join(" ")
    .split(/\s+/).length;
  return t(`${I}.essay.minutes`, {
    minutes: Math.max(1, Math.round(words / WORDS_A_MINUTE)),
  });
}
