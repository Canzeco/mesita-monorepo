"use client";

// Whether a place is open, and until when, for Memo's cards and the results.

import type { Place } from "@/lib/api/places";
import { cn } from "@/lib/utils";
import { cardFacts } from "./place-card";
import { enrichPlaceOverview } from "@/lib/adapters/enrich-overview";
import { useT } from "@/i18n/useT";

/** The third line after Open or Closed. A close that is tomorrow drops the
 *  clock ("Open tomorrow") so the row does not truncate. Open keeps the
 *  hour. Closed later today keeps the hour. */
function hoursTail(open: boolean, when: string | null | undefined): OpenTail | null {
  const label = when?.trim();
  if (!label) return null;
  if (!open && /^tomorrow\b/i.test(label)) return { key: "openTomorrow" };
  return open ? { key: "until", when: label } : { key: "opens", when: label };
}

type OpenTail = { key: "openTomorrow" | "until" | "opens"; when?: string };
type PlaceOpenFact = { open: boolean; tail: OpenTail | null };

/** Line three of a card: Open (`text-fact-open`) or Closed
 *  (`text-fact-closed`) and the hour from `hoursTail`; null when the hours
 *  are unknown. No Google stars on a card (MESITA-6801). */
export function placeOpenFact(place: Place): PlaceOpenFact | null {
  const facts = cardFacts(place);
  if (facts.open === null) return null;
  const overview = enrichPlaceOverview(place);
  return {
    open: facts.open,
    tail: hoursTail(facts.open, facts.open ? overview.closes_at : overview.opens_at),
  };
}

/** Open in green or Closed in red, alone; null when the hours are unknown. */
export function PlaceOpenWord({ place, className }: { place: Place; className?: string }) {
  const t = useT();
  const { open } = cardFacts(place);
  if (open === null) return null;
  return (
    <span className={cn("font-semibold", open ? "text-fact-open" : "text-fact-closed", className)}>
      {t(open ? "common.label.open" : "common.label.closed")}
    </span>
  );
}

/** Line three of a board row: Open green or Closed red, then the hour. */
export function PlaceOpenLine({ place, className }: { place: Place; className?: string }) {
  const t = useT();
  const fact = placeOpenFact(place);
  if (!fact) return null;
  return (
    <span className={cn("block truncate", className)} data-row-open>
      <PlaceOpenWord place={place} />
      {fact.tail ? <span> · {t(`common.label.${fact.tail.key}`, { when: fact.tail.when })}</span> : null}
    </span>
  );
}
