import type { useT } from "@/i18n/useT";

// THE MESITA THESIS (MESITA-7553), the text of thesis/thesis.md: two bets in
// four parts, each with its product (Thesis 10.0, Pato, 2026-12-30,
// MESITA-8155). The other theses are saved in thesis/ and not printed. The
// text states no figure, so nothing here reads a price.

export const THESIS_HREF = "/investors/thesis";

const I = "guest.apps.investors";

/** The four parts, in the order they are read: a title and one paragraph. */
export const PARTS = ["prepay", "discovery", "together", "capital"] as const;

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
