import type { useT } from "@/i18n/useT";

// THE MESITA THESIS (MESITA-7553), the text of thesis/thesis.md: two pillars,
// five products and a conclusion (Thesis 11.1, Pato, 2026-12-30, MESITA-8187). The other theses are saved in thesis/ and not printed. The
// text states no figure, so nothing here reads a price.

export const THESIS_HREF = "/investors/thesis";

const I = "guest.apps.investors";

/** The five products and the conclusion, as read: a title and one paragraph. */
export const PARTS = [
  "guide",
  "wallet",
  "app",
  "capital",
  "bids",
  "conclusion",
] as const;

type T = ReturnType<typeof useT>;

const WORDS_A_MINUTE = 230;

/** How long the thesis takes to read, counted from its words. */
export function readingTime(t: T): string {
  const words = [
    t(`${I}.thesis.line`),
    t(`${I}.thesis.lede`),
    ...PARTS.flatMap((part) => [
      t(`${I}.thesis.${part}.title`),
      t(`${I}.thesis.${part}.p1`),
    ]),
  ]
    .join(" ")
    .split(/\s+/).length;
  return t(`${I}.essay.minutes`, {
    minutes: Math.max(1, Math.round(words / WORDS_A_MINUTE)),
  });
}
