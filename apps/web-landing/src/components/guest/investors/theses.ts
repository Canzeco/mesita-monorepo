import type { useT } from "@/i18n/useT";
import { pct } from "@/lib/credit-terms";
import { MESITA_FEE_BPS } from "@/lib/platform-prices";

// THE MESITA THESIS (MESITA-7553), the text of thesis/thesis.md: one thesis in
// two parts (Pato, 2026-12-29, MESITA-8127: "part one up, part two below, but
// only one thesis"; two theses from MESITA-8104 until then). Part one says why
// a place should be prepaid, part two how Mesita gets there, in four crusades.
// The fee in the text is the server's (lib/platform-prices.ts); the other
// figures are Pato's own words.

export const THESIS_HREF = "/investors/thesis";

/** The parts, in the order they are read; each is also its key and its #. */
export type ThesisId = "thesis" | "strategy";
export const PARTS: readonly ThesisId[] = ["thesis", "strategy"];

type Part = {
  part: string;
  /** `none`: paragraphs that follow the opening with no heading. `numbered`:
   *  the heading's first sentence is its number ("First crusade."). */
  heading: "plain" | "none" | "numbered";
  paragraphs: readonly string[];
};

type Thesis = {
  photo: string;
  /** The words over the title, under guest.apps.investors.essay. */
  order: "one" | "two";
  parts: readonly Part[];
};

export const THESES: Record<ThesisId, Thesis> = {
  thesis: {
    photo: "/guest/pages/essay-1.webp",
    order: "one",
    parts: [
      { part: "problems", heading: "plain", paragraphs: ["p1", "p2", "p3"] },
      { part: "solution", heading: "plain", paragraphs: ["p1", "p2", "p3"] },
      {
        part: "product",
        heading: "plain",
        paragraphs: ["p1", "p2", "p3", "p4", "p5"],
      },
      { part: "outcome", heading: "plain", paragraphs: ["p1", "p2"] },
    ],
  },
  strategy: {
    photo: "/guest/pages/essay-2.webp",
    order: "two",
    parts: [
      { part: "market", heading: "none", paragraphs: ["p1", "p2"] },
      {
        part: "first",
        heading: "numbered",
        paragraphs: ["p1", "p2", "p3", "p4"],
      },
      {
        part: "second",
        heading: "numbered",
        paragraphs: ["p1", "p2", "p3", "p4"],
      },
      {
        part: "third",
        heading: "numbered",
        paragraphs: ["p1", "p2", "p3", "p4"],
      },
      { part: "fourth", heading: "numbered", paragraphs: ["p1", "p2"] },
      { part: "outcome", heading: "plain", paragraphs: ["p1", "p2"] },
    ],
  },
};

/** What the texts interpolate: Mesita's fee on a prepayment. */
const VALUES = { fee: pct(MESITA_FEE_BPS.voucher) };

type T = ReturnType<typeof useT>;

/** One paragraph's words. */
export function paragraph(t: T, id: ThesisId, part: string, p: string): string {
  return t(`guest.apps.investors.${id}.${part}.${p}`, VALUES);
}

const WORDS_A_MINUTE = 230;

/** How long the whole thesis takes to read, counted from its words. */
export function readingTime(t: T): string {
  const words = PARTS.flatMap((id) => [
    t(`guest.apps.investors.${id}.lede`),
    ...THESES[id].parts.flatMap(({ part, paragraphs }) =>
      paragraphs.map((p) => paragraph(t, id, part, p)),
    ),
  ])
    .join(" ")
    .split(/\s+/).length;
  return t("guest.apps.investors.essay.minutes", {
    minutes: Math.max(1, Math.round(words / WORDS_A_MINUTE)),
  });
}
