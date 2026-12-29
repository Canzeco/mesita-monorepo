import type { useT } from "@/i18n/useT";
import { pct } from "@/lib/credit-terms";
import { MESITA_FEE_BPS } from "@/lib/platform-prices";

// THE TWO MESITA THESES (MESITA-7553; two since version 8.0, MESITA-8104,
// Pato, 2026-12-28: "I think we need two thesis. One for why prepayments and
// the other for GTM"), the text of thesis/thesis.md: the first says why a
// place should be prepaid, the second how Mesita gets there, in four
// crusades. Each has its own page (MESITA-8114); the Mesita page opens both. The
// fee in the text is the server's (lib/platform-prices.ts); the other figures
// are Pato's own words.

export type ThesisId = "thesis" | "strategy";

type Part = {
  part: string;
  /** `none`: paragraphs that follow the opening with no heading. `numbered`:
   *  the heading's first sentence is its number ("First crusade."). */
  heading: "plain" | "none" | "numbered";
  paragraphs: readonly string[];
};

type Thesis = {
  href: string;
  photo: string;
  /** The words over the title, under guest.apps.investors.essay. */
  order: "first" | "second";
  /** The one to read after it. */
  next: ThesisId;
  parts: readonly Part[];
};

export const THESES: Record<ThesisId, Thesis> = {
  thesis: {
    href: "/investors/thesis",
    photo: "/guest/pages/essay-1.webp",
    order: "first",
    next: "strategy",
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
    href: "/investors/strategy",
    photo: "/guest/pages/essay-2.webp",
    order: "second",
    next: "thesis",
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

/** "First thesis" and how long it takes to read, counted from its words. */
export function thesisFacts(
  t: T,
  id: ThesisId,
): { order: string; time: string } {
  const { order, parts } = THESES[id];
  const words = [
    t(`guest.apps.investors.${id}.lede`),
    ...parts.flatMap(({ part, paragraphs }) =>
      paragraphs.map((p) => paragraph(t, id, part, p)),
    ),
  ]
    .join(" ")
    .split(/\s+/).length;
  return {
    order: t(`guest.apps.investors.essay.${order}`),
    time: t("guest.apps.investors.essay.minutes", {
      minutes: Math.max(1, Math.round(words / WORDS_A_MINUTE)),
    }),
  };
}
