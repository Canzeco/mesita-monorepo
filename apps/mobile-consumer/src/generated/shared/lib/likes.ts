// Home's likes line (MESITA-5687; the phone's MESITA-5717; one rule for both
// since MESITA-5910). Pure: the words are each app's i18next catalog, under
// the same `home.likes.*` keys, so this module carries the rule and no word.

/** What the line reads of a place's likes: the stored total and the lead's
 *  first name. Both apps' PlaceLikes fit it. */
export type LikesLead = {
  total: number;
  /** Null when the lead gave no first name, or on an older answer. */
  lead?: { name: string } | null;
};

/** The catalog key the line uses, and what fills it. `others` is the number
 *  written the language's way; `count` picks the plural form. */
export type LikesWords = (
  key: "home.likes.one" | "home.likes.others",
  vars: { name: string; count?: number; others?: string },
) => string;

/** The sentence beside the faces, and the bar's accessible label:
 *  "Ana likes this" · "Ana and 1 other like this" · "Ana and 7,012 others
 *  like this", in the guest's language. Null when the answer names no lead
 *  (an older answer, or a lead who gave no first name): the bar then reads
 *  as it did before the name. */
export function likesSentence(likes: LikesLead, words: LikesWords, locale = "en-US"): string | null {
  const name = likes.lead?.name?.trim();
  if (!name) return null;
  const others = Math.max(0, Math.trunc(likes.total) - 1);
  if (others === 0) return words("home.likes.one", { name });
  return words("home.likes.others", { name, count: others, others: others.toLocaleString(locale) });
}
