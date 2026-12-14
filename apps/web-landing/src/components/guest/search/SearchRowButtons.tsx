"use client";

import { BadgePercent, CalendarCheck } from "lucide-react";
import type { OfferInput } from "@mesita/place-profile";
import { VOUCHER_TONE } from "@mesita/place-profile/lib/offers";
import type { Place } from "@/lib/api/places";
import { isGoogleOnlyPlace } from "@/lib/place-placeholder";
import { cn } from "@/lib/utils";
import { useT } from "@/i18n/useT";
import { openAppDialog } from "../app/open-app-dialogs";
import { cardOfferBoxes, listCardReservable } from "../home/offer-button";
import { Skeleton } from "../home/Skeleton";

// A DISCOVER CARD'S TWO BUTTONS (MESITA-6690; MESITA-6706, Pato 2026-12-11:
// "don't use button to save not even to share, just Reserve (red) Discounts
// (Green)"), side by side:
// - Reserve is red and Discounts green when the place offers them ("the red
//   and green must ask you to use the app in an special modal"): each opens
//   the app modal naming the place (AppDialogs, kinds reserve · discounts).
// - Never locked since MESITA-6738: a place that takes no reservations or
//   sells no credits still shows both in colour; the app says the rest.
// - EACH WEARS ITS ICON (MESITA-6749, Pato 2026-12-11: "both discounts and
//   reserve must have icons"): Reserve a calendar check, Discounts the
//   percent badge (the phone's and the app download page's marks).
// - ONE STEP (MESITA-6749: "vertical and horizontal must be the same"): the
//   gap between the two is the card's own padding, 8px on the map card
//   (ROW_INFO p-2), 12px in the places column (SearchListRow's STEP).

/** One cell: 36px, an icon and a word, centred, never wrapped. Under 400px
 *  the icon goes, so "Discounts" fits a 375px phone's card (MESITA-6848). */
const CELL =
  "max-[399px]:[&>svg]:hidden flex h-9 min-w-0 items-center justify-center gap-1 rounded-[10px] px-1.5 text-[12px] font-semibold whitespace-nowrap outline-none";
const LIVE =
  "transition hover:opacity-90 active:scale-[0.99] focus-visible:ring-primary focus-visible:ring-2";

/** What a card may offer, on Home's rules. */
export function searchRowOffers(place: Place): {
  reservable: boolean;
  creditsPct: number | null;
} {
  if (isGoogleOnlyPlace(place)) return { reservable: false, creditsPct: null };
  const offers = place.offers
    ? ({
        ...place.offers,
        vouchers_on_sale: place.vouchers_on_sale,
      } as OfferInput)
    : null;
  const box = cardOfferBoxes(offers)[0];
  return {
    reservable: listCardReservable(place),
    creditsPct: box ? box.pct : null,
  };
}

/** The places column's size (MESITA-6711). */
const BIG = "h-11 gap-2 rounded-[12px] text-[15px]";
/** The gap between the two: the card's padding (MESITA-6749). */
const GAP = "gap-2";
const BIG_GAP = "gap-3";
/** The icon: 14px, 18 in the places column. */
const ICON = "size-3.5 shrink-0";
const BIG_ICON = "size-[18px]";

/** Reserve · Discounts: always in colour, never locked (MESITA-6738, Pato
 *  2026-12-11: "don't block them. display with color, but when clicked, use
 *  the modal to download app"). Each opens the app modal naming the place;
 *  the bonus shows only when the place sells credits. */
export function SearchRowButtons({
  place,
  className,
  big = false,
}: {
  place: Place;
  className?: string;
  /** The places column's 44px buttons, Discounts naming its bonus (MESITA-6711). */
  big?: boolean;
}) {
  const t = useT();
  const { creditsPct } = searchRowOffers(place);
  const discounts = t("home.card.discounts");
  const words = big && creditsPct !== null ? `${discounts} +${creditsPct}%` : discounts;
  return (
    <div className={cn("grid grid-cols-2", big ? BIG_GAP : GAP, className)} data-row-buttons>
      <button
        type="button"
        onClick={() => openAppDialog("reserve", place.name)}
        aria-label={t("home.card.reserveInApp", { place: place.name })}
        className={cn(CELL, LIVE, "bg-reserve text-reserve-foreground", big && BIG)}
        data-tile-reserve
      >
        <CalendarCheck aria-hidden strokeWidth={2.25} className={cn(ICON, big && BIG_ICON)} />
        <span className="truncate">Reserve</span>
      </button>
      <button
        type="button"
        onClick={() => openAppDialog("discounts", place.name)}
        aria-label={t("home.card.creditsInApp", { words, place: place.name })}
        className={cn(CELL, LIVE, VOUCHER_TONE.voucher_1000, big && BIG)}
        data-tile-bonus
      >
        <BadgePercent aria-hidden strokeWidth={2.25} className={cn(ICON, big && BIG_ICON)} />
        <span className="truncate">{words}</span>
      </button>
    </div>
  );
}

/** The two buttons while the catalog loads. */
export function SearchRowButtonsSkeleton({
  className,
  big = false,
}: {
  className?: string;
  big?: boolean;
}) {
  return (
    <div className={cn("grid grid-cols-2", big ? BIG_GAP : GAP, className)} aria-hidden>
      {[0, 1].map((i) => (
        <Skeleton key={i} className={big ? "h-11 rounded-[12px]" : "h-9 rounded-[10px]"} />
      ))}
    </div>
  );
}
