"use client";

// The card's three fact lines, imported from the old guest web (MESITA-6436);
// the phone's place-card.tsx prints the same ones.

import { FacebookGlyph, InstagramGlyph } from "@mesita/place-profile";

import type { Place } from "@/lib/api/places";
import { cn, formatCompactCount } from "@/lib/utils";
import { cardFacts } from "./place-card";
import { enrichPlaceOverview } from "@/lib/adapters/enrich-overview";
import { useT } from "@/i18n/useT";

/** A CARD'S PRICE IS THE TIER, NEVER THE MONEY (Pato, 2026-12-22,
 *  MESITA-7673: an exact range scares people): four dollar signs, the
 *  place's own in ink and the rest greyed, as Business › Profile draws them.
 *  From the place's price level alone; no level, nothing, never a guess from
 *  a range. The place page keeps the range. */
export function PriceSigns({ place, lead }: { place: Place; lead?: string }) {
  const signs = cardFacts(place).price;
  if (!signs) return null;
  return (
    <>
      {lead}
      <span className="font-semibold tracking-wide" aria-label={signs} data-price-signs>
        <span aria-hidden className="text-ds-ink">
          {signs}
        </span>
        <span aria-hidden className="text-muted-foreground/40">
          {"$".repeat(Math.max(0, 4 - signs.length))}
        </span>
      </span>
    </>
  );
}

/** The networks a card counts, in order: Instagram, then Facebook. A
 *  network with no followers on record is left out. Never Google's stars
 *  (MESITA-6801): those are the place page's. */
export function cardNetworks(place: Place): { name: string; count: string }[] {
  const rows: [string, number | null | undefined][] = [
    ["Instagram", place.instagram_followers_count],
    ["Facebook", place.facebook_followers],
  ];
  return rows.flatMap(([name, n]) =>
    typeof n === "number" && n > 0 ? [{ name, count: formatCompactCount(n) }] : [],
  );
}

/** A CARD'S NETWORK COUNTERS, ONE SMALL GREY LINE (Pato, 2026-12-22,
 *  MESITA-7687): each network's mark and its followers in short ("116K"),
 *  dots between as on the fact lines, under the facts and over Reserve. It
 *  takes the card's spare room, never more height. A place with no counter
 *  draws nothing, no placeholder. PR 7426 had taken the three grey boxes
 *  (MESITA-7410) off the card; this is what stays of them. */
export function NetworkCounts({ place, className }: { place: Place; className?: string }) {
  const networks = cardNetworks(place);
  if (networks.length === 0) return null;
  return (
    <span
      className={cn(
        "text-muted-foreground flex min-w-0 items-center gap-1.5 overflow-hidden text-[12px] font-medium whitespace-nowrap tabular-nums",
        className,
      )}
      data-row-networks
    >
      {networks.map((n, i) => (
        <span key={n.name} className="flex shrink-0 items-center gap-1" aria-label={`${n.name} ${n.count}`}>
          {i > 0 ? <span aria-hidden>·</span> : null}
          {n.name === "Instagram" ? (
            <InstagramGlyph className="size-3" strokeWidth={2} />
          ) : (
            <FacebookGlyph className="size-3" strokeWidth={2} />
          )}
          <span aria-hidden>{n.count}</span>
        </span>
      ))}
    </span>
  );
}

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

/** Line three of a board row: Open green or Closed red, then the hour. */
export function PlaceOpenLine({ place, className }: { place: Place; className?: string }) {
  const t = useT();
  const fact = placeOpenFact(place);
  if (!fact) return null;
  return (
    <span className={cn("block truncate", className)} data-row-open>
      <span className={cn("font-semibold", fact.open ? "text-fact-open" : "text-fact-closed")}>
        {t(fact.open ? "common.label.open" : "common.label.closed")}
      </span>
      {fact.tail ? <span> · {t(`common.label.${fact.tail.key}`, { when: fact.tail.when })}</span> : null}
    </span>
  );
}
