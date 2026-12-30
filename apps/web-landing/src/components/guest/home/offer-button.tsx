import {
  cardBonuses,
  type CardBonus,
  type OfferInput,
} from "@mesita/place-profile/lib/offers";

// WHAT A PLACE SELLS, as the shared rule reads a list row (cardBonuses). Any
// offer at all makes it a Partner in the Guide (search/search-pins.ts).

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
