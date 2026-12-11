"use client";

import type { OfferInput } from "@mesita/place-profile";
import { VOUCHER_TONE } from "@mesita/place-profile/lib/offers";
import type { Place } from "@/lib/api/places";
import { isGoogleOnlyPlace } from "@/lib/place-placeholder";
import { cn } from "@/lib/utils";
import { useT } from "@/i18n/useT";
import { openAppDialog } from "../app/open-app-dialogs";
import { OffLock } from "../home/place-card";
import { cardOfferBoxes, listCardReservable } from "../home/offer-button";
import { Skeleton } from "../home/Skeleton";

// A DISCOVER CARD'S TWO BUTTONS (MESITA-6690; MESITA-6706, Pato 2026-12-11:
// "don't use button to save not even to share, just Reserve (red) Discounts
// (Green)"), side by side:
// - Reserve is red and Discounts green when the place offers them ("the red
//   and green must ask you to use the app in an special modal"): each opens
//   the app modal naming the place (AppDialogs, kinds reserve · discounts).
// - "if blocked, its blocked because it doesn't offer": a place that takes no
//   reservations, or sells no credits, shows that cell grey with the lock,
//   not clickable. The rules are Home's (listCardReservable, cardOfferBoxes);
//   a Google-only row offers neither.

/** One cell: 36px, a word, centred, never wrapped. */
const CELL =
  "flex h-9 min-w-0 items-center justify-center gap-1 rounded-[10px] px-1.5 text-[12px] font-semibold whitespace-nowrap outline-none";
const LIVE =
  "transition hover:opacity-90 active:scale-[0.99] focus-visible:ring-primary focus-visible:ring-2";
const OFF = "bg-muted text-muted-foreground cursor-not-allowed";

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
const BIG = "h-11 rounded-[12px] text-sm";

function Blocked({ children, big }: { children: React.ReactNode; big?: boolean }) {
  return (
    <button type="button" disabled className={cn(CELL, OFF, big && BIG)}>
      <OffLock className="mr-0 h-3 w-3" />
      <span className="truncate">{children}</span>
    </button>
  );
}

/** Reserve · Discounts. */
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
  const { reservable, creditsPct } = searchRowOffers(place);
  const discounts = t("home.card.discounts");
  return (
    <div className={cn("grid grid-cols-2 gap-1.5", className)} data-row-buttons>
      {reservable ? (
        <button
          type="button"
          onClick={() => openAppDialog("reserve", place.name)}
          aria-label={t("home.card.reserveInApp", { place: place.name })}
          className={cn(CELL, LIVE, "bg-reserve text-reserve-foreground", big && BIG)}
          data-tile-reserve
        >
          Reserve
        </button>
      ) : (
        <Blocked big={big}>Reserve</Blocked>
      )}
      {creditsPct !== null ? (
        <button
          type="button"
          onClick={() => openAppDialog("discounts", place.name)}
          aria-label={t("home.card.creditsInApp", {
            words: `${discounts} +${creditsPct}%`,
            place: place.name,
          })}
          className={cn(CELL, LIVE, VOUCHER_TONE.voucher_1000, big && BIG)}
          data-tile-bonus
        >
          <span className="truncate">{big ? `${discounts} +${creditsPct}%` : discounts}</span>
        </button>
      ) : (
        <Blocked big={big}>{discounts}</Blocked>
      )}
    </div>
  );
}

/** The two buttons while the catalog loads. */
export function SearchRowButtonsSkeleton({
  className,
}: {
  className?: string;
}) {
  return (
    <div className={cn("grid grid-cols-2 gap-1.5", className)} aria-hidden>
      {[0, 1].map((i) => (
        <Skeleton key={i} className="h-9 rounded-[10px]" />
      ))}
    </div>
  );
}
