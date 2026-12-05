"use client";

import { useState } from "react";
import { Quote, StarRow } from "./review-card-parts";
import type { PlaceDetail } from "../place-detail";
import { usePlaceProfileLocale } from "../i18n";
import { dateLocale } from "../lib/money";

// One Google review card. Lives in its own client file because the
// long-quote read-more toggle needs state.
//
// ANONYMOUS (Pato, MESITA-2916): no name, no initial, no reviewer photo —
// only the stars, the date and the comment. No G per row (MESITA-2927):
// the list's privacy line carries the one Google mark.
//
//   ★★★★★  date
//   Quote... (truncated)
//   [Read more]                                     (when truncated)

const LONG_QUOTE_THRESHOLD = 220;

export function ReviewCard({
  review,
}: {
  review: PlaceDetail["google_reviews"][number];
}) {
  const [expanded, setExpanded] = useState(false);
  const locale = usePlaceProfileLocale();
  const isLong = review.quote.length > LONG_QUOTE_THRESHOLD;
  return (
    <article className="flex w-full flex-col gap-2">
      <div className="flex items-center gap-2">
        <StarRow rating={review.rating} />
        <span className="text-muted-foreground flex-1 text-xs">
          {formatReviewDate(review.date, locale)}
        </span>
      </div>
      <Quote
        text={review.quote}
        truncated={isLong && !expanded}
        onExpand={isLong && !expanded ? () => setExpanded(true) : undefined}
      />
    </article>
  );
}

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
  // "auto" says "today" and "yesterday"; past those, "always" keeps the
  // number ("1 week ago", never "last week"). The first letter is a capital,
  // as the English words were.
  const capital = (words: string) => words.charAt(0).toUpperCase() + words.slice(1);
  const say = (n: number, unit: Intl.RelativeTimeFormatUnit) =>
    capital(new Intl.RelativeTimeFormat(tag, { numeric: "always" }).format(-n, unit));
  const near = new Intl.RelativeTimeFormat(tag, { numeric: "auto" });
  if (diffMs < day) return capital(near.format(0, "day"));
  if (diffMs < 2 * day) return capital(near.format(-1, "day"));
  if (diffMs < 7 * day) return say(Math.floor(diffMs / day), "day");
  if (diffMs < 30 * day) return say(Math.floor(diffMs / (7 * day)), "week");
  if (diffMs < 365 * day) return say(Math.floor(diffMs / (30 * day)), "month");
  return say(Math.floor(diffMs / (365 * day)), "year");
}
