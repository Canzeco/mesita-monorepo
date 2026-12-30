// What the place screen's pinned row says (MESITA-4151, Pato: "only two
// buttons ... reservations button must be black, and the offers button must
// be moving ... just like the banner in home"): Reserve · Offers. Wallet and
// Pay left the row; the bar has both. Each tile either WORKS here or is Off,
// and nothing is typed in here: Reserve reads the place's own bit, Offers the
// server's list-vouchers read (place.money) through the shared slides.

import { capabilityOn } from "../capabilities";
import type { PlaceDetail } from "../place-detail";
import type { PlaceProfileCatalogKey } from "../i18n/catalog";
import { bestVoucherPct, rowOfferSlides, type OfferSlide } from "./offers";
import { isReserveActionEnabled } from "./place-profile-actions";

/** `note`: what the Off sheet says instead of its standard line (MESITA-3604),
 *  in English; `noteKey`: the same sentence's catalog key, so a screen in
 *  another language reads its translation (MESITA-5923). */
export type MesitaTileState = { works: boolean; note?: string; noteKey?: PlaceProfileCatalogKey };
export type MesitaRowState = {
  reserve: MesitaTileState;
  /** Offers works when at least one slide shows; `loading` while the first
   *  money read is out. */
  offers: MesitaTileState & { loading: boolean; slides: OfferSlide[] };
};

/** The Offers Off sheet while Mesita pauses voucher sales, in English (the
 *  catalog's `prepayPaused`; the row hands both). */
export const PREPAY_PAUSED = "Prepay is paused for a moment. Try again soon.";

/** Prepay's percent on the place screen: the highest bonus among the vouchers
 *  on sale here, 0 when there is none. A list row carries `voucher_pct`
 *  (bestVoucherPct, the cards' number); the place read does not, and its
 *  catalog's own amounts give the same whole percent (rowOfferSlides). Above 0
 *  the place is a Mesita Partner (MESITA-8176). */
export function prepayPct(place: Pick<PlaceDetail, "money" | "capabilities">): number {
  if (!capabilityOn(place, "payments")) return 0;
  const lead = rowOfferSlides(place.money)[0];
  return lead ? Math.max(bestVoucherPct(place.money), lead.bonus ?? 0) : 0;
}

export function mesitaRowState(place: Pick<PlaceDetail, "reservations_enabled" | "reservable" | "money" | "capabilities">, loading = false, locale?: string | null): MesitaRowState {
  // MESITA-7700: a product Mesita switched off draws nothing, whatever the
  // place's own fields say. The server's no wins over the switch: a place with
  // no number to call would refuse the booking (MESITA-8176).
  const reserve: MesitaTileState = { works: capabilityOn(place, "reservations") && place.reservable !== false && isReserveActionEnabled(place) };
  if (!capabilityOn(place, "payments")) return { reserve, offers: { works: false, loading: false, slides: [] } };
  const money = place.money;
  // No read yet: a quiet "…" while it is out; none coming (admin's preview,
  // a Google-only card): Off, never a promised offer.
  if (!money) return { reserve, offers: { works: false, loading, slides: [] } };
  // Home's words, the best standard bonus only (Pato, MESITA-4162: 
  // "USE THE HIGHEST PREPAY THING").
  // The row's own words since MESITA-4184: Prepay first, "+N% Bonus", App
  // Pay and Cash Pay (rowOfferSlides).
  const slides = rowOfferSlides(money, locale);
  // Mesita's own "Pause voucher sales" is not the place's choice (MESITA-3604).
  const paused = Object.values(money.unavailable ?? {}).includes("paused");
  return {
    reserve,
    offers: slides.length > 0
      ? { works: true, loading: false, slides }
      : { works: false, loading: false, slides, ...(paused ? { note: PREPAY_PAUSED, noteKey: "prepayPaused" as const } : {}) },
  };
}
