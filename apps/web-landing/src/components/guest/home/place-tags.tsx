"use client";

// WHAT A PLACE IS, for the Guide's row and its card on the map (MESITA-8176):
// the Premier and Partner tags, and the price signs beside the kind.

import { PremierRosette } from "@mesita/place-profile";

import { useT } from "@/i18n/useT";
import type { Place } from "@/lib/api/places";
import { cn } from "@/lib/utils";

import { cardFacts } from "./place-card";

const TAG =
  "inline-flex h-6 items-center gap-1 rounded-full px-2 text-ds-caption-1 font-semibold whitespace-nowrap";

/** Premier in gold, Partner in green, each with the seal in dark (Pato,
 *  MESITA-8270); nothing for a place that is neither. */
export function PlaceTags({
  premier,
  partner,
  className,
}: {
  premier: boolean;
  partner: boolean;
  className?: string;
}) {
  const t = useT();
  if (!premier && !partner) return null;
  return (
    <span className={cn("flex gap-1", className)} data-place-tags>
      {premier ? (
        <span className={cn(TAG, "bg-ds-premier-gold text-ds-premier-ink")}>
          <PremierRosette
            decorative
            className="size-3.5"
            fill="var(--ds-premier-ink)"
            check="var(--ds-premier-gold)"
          />
          {t("home.card.premierTag")}
        </span>
      ) : null}
      {partner ? (
        <span
          className={cn(
            TAG,
            "bg-(--ds-buy-credits) text-(--ds-on-buy-credits)",
          )}
        >
          <PremierRosette
            decorative
            className="size-3.5"
            fill="var(--ds-on-buy-credits)"
            check="var(--ds-buy-credits)"
          />
          {t("guest.search.partner")}
        </span>
      ) : null}
    </span>
  );
}

/** "$$ · Deli": the price out of four signs, the ones it lacks faint, then
 *  the kind. Either alone when the other is unknown; nothing with neither.
 *  `zone`: the part of the city, said last and only from md. */
export function PriceAndKind({
  place,
  zone = null,
  className,
}: {
  place: Place;
  zone?: string | null;
  className?: string;
}) {
  const { price, kind } = cardFacts(place);
  if (!price && !kind && !zone) return null;
  return (
    <span className={cn("block truncate", className)} data-row-facts>
      {price ? (
        <>
          <span className="text-ds-ink font-semibold">{price}</span>
          <span className="text-ds-faint" aria-hidden>
            {"$".repeat(4 - price.length)}
          </span>
        </>
      ) : null}
      {price && kind ? " · " : null}
      {kind}
      {zone ? (
        <span className="max-md:hidden">
          {price || kind ? " · " : null}
          {zone}
        </span>
      ) : null}
    </span>
  );
}
