"use client";

import {
  cardBonuses,
  type CardBonus,
  type OfferInput,
} from "@mesita/place-profile/lib/offers";
import { useT } from "@/i18n/useT";
import { useCapabilities } from "@/lib/use-capabilities";
import { cn } from "@/lib/utils";

// WHAT A CARD OFFERS (MESITA-7659, Pato 2026-12-22): Buy and Bid only, each
// a bonus button, "+20% Buy Bonus" · "+50% Bid Bonus", in a strip under the
// card's photo-and-details row (search/CardBonusStrip). The numbers are the
// shared rule's (cardBonuses): the highest voucher bonus on sale here, and
// the bonus a bid starts at where the place takes bids. No Pay Bill on a
// card. The Discounts cell and the gold Premier pill on the photo are gone.

/** A list row's offers as the shared rule reads them. */
export function cardOfferBoxes(
  place: {
    offers?: {
      sell: string[];
      voucher_pct?: Partial<Record<string, number>> | null;
      bid_pct?: number | null;
    } | null;
    vouchers_on_sale?: boolean | null;
  },
): CardBonus[] {
  if (!place.offers) return [];
  const offers: OfferInput = {
    ...place.offers,
    vouchers_on_sale: place.vouchers_on_sale,
  };
  return cardBonuses(offers);
}

/** A list card may show Reserve (MESITA-5021): the switch on and a phone on
 *  the row; a missing flag is not a yes. */
export function listCardReservable(place: {
  reservations_enabled?: boolean | null;
  phone?: string | null;
}): boolean {
  return (
    place.reservations_enabled === true && (place.phone ?? "").trim() !== ""
  );
}

/** A Premier place on a card (Pato, 2026-12-22, MESITA-7659): a pink pill
 *  with dark words beside the place's name, never on the photo, never on
 *  two lines. It keeps its width; the name beside it is what gets cut.
 *  Premier hidden (MESITA-7700): no pill, whatever the row says. */
export function PremierPill({ className }: { className?: string }) {
  const t = useT();
  const caps = useCapabilities();
  if (!caps.premier) return null;
  return (
    <span
      className={cn(
        "inline-flex h-5 shrink-0 items-center gap-1 rounded-full bg-(--ds-tint) px-2 font-sans text-[11px] leading-none font-semibold whitespace-nowrap text-(--ds-on-tint)",
        className,
      )}
      data-card-premier
    >
      <span aria-hidden>★</span>
      {t("home.card.premierTag")}
    </span>
  );
}
