"use client";

import { useState } from "react";
import { Quote, StarRow } from "./review-card-parts";
import type { PlaceDetail } from "../place-detail";
import { usePlaceProfileLocale } from "../i18n";
import { formatReviewDate } from "../lib/review-date";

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
        <span className="text-muted-foreground flex-1 text-ds-caption-1">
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
