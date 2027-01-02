import type { useT } from "@/i18n/useT";

// THE MESITA THESIS (MESITA-7553), the text of thesis/thesis.md: one bet,
// "Independent restaurants and cafes need a prepayment platform." (Thesis 12.0,
// Pato, 2027-01-02, MESITA-8253). An opening, the problem, three reasons,
// three systems, the two consumer apps and a conclusion. The other theses are
// saved in thesis/ and not printed. The text states no figure, so nothing
// here reads a price.

export const THESIS_HREF = "/investors/thesis";

const I = "guest.apps.investors";

/** The opening, under the thesis line: two paragraphs. */
export const LEDE = ["p1", "p2"] as const;

/**
 * The five parts, as read: a title and its paragraphs. A paragraph named
 * `{ lead }` opens with words in bold (`<key>.lead`, then `<key>.text`);
 * a plain name is one string.
 */
export const PARTS = [
  { id: "problem", paragraphs: ["p1", "p2"] },
  {
    id: "why",
    paragraphs: [
      "p1",
      { lead: "cashflow" },
      { lead: "wholesale" },
      { lead: "commitment" },
    ],
  },
  {
    id: "built",
    paragraphs: [
      "p1",
      { lead: "guide" },
      { lead: "wallet" },
      { lead: "capital" },
    ],
  },
  {
    id: "platforms",
    paragraphs: [
      "p1",
      { lead: "mini" },
      { lead: "app" },
      { lead: "two" },
      { lead: "first" },
      { lead: "second" },
      "close",
    ],
  },
  { id: "conclusion", paragraphs: ["p1"] },
] as const;

type T = ReturnType<typeof useT>;

const WORDS_A_MINUTE = 230;

/** How long the thesis takes to read, counted from its words. */
export function readingTime(t: T): string {
  const words = [
    t(`${I}.thesis.line`),
    ...LEDE.map((p) => t(`${I}.thesis.lede.${p}`)),
    ...PARTS.flatMap((part) => [
      t(`${I}.thesis.${part.id}.title`),
      ...part.paragraphs.flatMap((p) =>
        typeof p === "string"
          ? [t(`${I}.thesis.${part.id}.${p}`)]
          : [
              t(`${I}.thesis.${part.id}.${p.lead}.lead`),
              t(`${I}.thesis.${part.id}.${p.lead}.text`),
            ],
      ),
    ]),
  ]
    .join(" ")
    .split(/\s+/).length;
  return t(`${I}.essay.minutes`, {
    minutes: Math.max(1, Math.round(words / WORDS_A_MINUTE)),
  });
}
