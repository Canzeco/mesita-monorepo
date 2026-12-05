// A REVIEW'S DATE (MESITA-5954): how long ago a Google review was written,
// in the guest's language, from the runtime's own words: "Today", "Hoy",
// "3 days ago", "hace 3 días". Web (ReviewCard) and phone (the Reviews
// screen) read this one rule; sync-shared copies it to the phone.

import { dateLocale } from "./money";

/** Enricher stores ISO `published`; mocks use relative strings — show either
 *  cleanly. In the guest's language (MESITA-5954): "Today", "Hoy", "3 days
 *  ago", "hace 3 días", from the runtime's own words. */
export function formatReviewDate(raw: string, locale?: string | null, now: number = Date.now()): string {
  if (!raw) return "";
  const t = Date.parse(raw);
  if (!Number.isFinite(t)) return raw;
  const tag = dateLocale(locale);
  const diffMs = now - t;
  if (diffMs < 0) {
    return new Date(t).toLocaleDateString(tag, {
      month: "short",
      day: "numeric",
      year: "numeric",
    });
  }
  const day = 86_400_000;
  const days = Math.floor(diffMs / day);
  const [n, unit]: [number, "day" | "week" | "month" | "year"] =
    diffMs < 7 * day
      ? [days, "day"]
      : diffMs < 30 * day
        ? [Math.floor(diffMs / (7 * day)), "week"]
        : diffMs < 365 * day
          ? [Math.floor(diffMs / (30 * day)), "month"]
          : [Math.floor(diffMs / (365 * day)), "year"];
  // A runtime without RelativeTimeFormat (an older phone engine) reads the
  // English words it always did.
  if (typeof Intl.RelativeTimeFormat !== "function") {
    if (days === 0) return "Today";
    if (days === 1) return "Yesterday";
    return `${n} ${unit}${n === 1 ? "" : "s"} ago`;
  }
  // "auto" says "today" and "yesterday"; past those, "always" keeps the
  // number ("1 week ago", never "last week"). The first letter is a capital,
  // as the English words were.
  const words = new Intl.RelativeTimeFormat(tag, { numeric: days < 2 ? "auto" : "always" }).format(-n, unit);
  return words.charAt(0).toUpperCase() + words.slice(1);
}
