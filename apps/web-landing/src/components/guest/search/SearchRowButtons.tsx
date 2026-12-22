"use client";

import { CalendarCheck } from "lucide-react";
import { bonusPctWords } from "@mesita/place-profile/lib/offers";
import type { Place } from "@/lib/api/places";
import { isGoogleOnlyPlace } from "@/lib/place-placeholder";
import { cn } from "@/lib/utils";
import { useT } from "@/i18n/useT";
import { openAppDialog } from "../app/open-app-dialogs";
import { cardOfferBoxes } from "../home/offer-button";
import { Skeleton } from "../home/Skeleton";

// A DISCOVER CARD'S BUTTONS (MESITA-7659, Pato 2026-12-22; before it Reserve
// · Discounts side by side, MESITA-6690, MESITA-7649):
// - RESERVE, black, alone in the card's details, their full width. Never
//   locked (MESITA-6738): a place that takes no reservations still shows it;
//   the app says the rest.
// - THE BONUS STRIP, under the card's photo-and-details row, the card's
//   full width: up to two buttons side by side, Buy Bonus green and Bid
//   Bonus blue, dark words on both. Each is a big heavy percent and a small
//   label on one line: "+20% Buy Bonus". Buy shows the highest bonus among
//   the vouchers the place sells, Bid the bonus a bid starts at. A place
//   with no vouchers has no Buy, one with no bids no Bid, one alone takes
//   the full width, and a place with neither has no strip. No Pay Bill here.
// - Every button is the same height and corner, and opens the app modal
//   naming the place (AppDialogs): the web sells nothing.

/** One button's box: 36px, centred, never wrapped. */
const CELL =
  "flex h-9 min-w-0 items-center justify-center rounded-(--ds-radius-sm) px-2 whitespace-nowrap outline-none";
const LIVE =
  "transition hover:opacity-90 active:scale-[0.99] focus-visible:ring-primary focus-visible:ring-2";
/** The places column's size, 40px (MESITA-6711, MESITA-7403). */
const BIG = "h-10";
/** Reserve is black (Pato, 2026-12-21, MESITA-7649), on every card. */
const DARK = "bg-(--ds-ink) text-(--ds-on-dark)";
/** The bonus colours, the design system's: voucher green, bid blue, dark
 *  words on both (Pato, 2026-12-22). */
const BONUS_TONE = {
  buy: "bg-(--ds-buy-credits) text-(--ds-on-buy-credits)",
  bid: "bg-(--ds-bid-credits) text-(--ds-on-buy-credits)",
} as const;

/** Reserve: always in colour, never locked (MESITA-6738). */
export function SearchRowButtons({
  place,
  className,
  big = false,
}: {
  place: Place;
  className?: string;
  /** The places column's 40px. */
  big?: boolean;
}) {
  const t = useT();
  return (
    <div className={cn("grid grid-cols-1", className)} data-row-buttons>
      <button
        type="button"
        onClick={() => openAppDialog("reserve", place.name)}
        aria-label={t("home.card.reserveInApp", { place: place.name })}
        className={cn(
          CELL,
          LIVE,
          DARK,
          "gap-1 text-[12px] font-semibold",
          big && BIG,
          big && "lg:text-[13px]",
        )}
        data-tile-reserve
      >
        <CalendarCheck
          aria-hidden
          strokeWidth={2.25}
          className={cn("size-3.5 shrink-0", big && "size-4")}
        />
        <span className="truncate">{t("common.label.reserve")}</span>
      </button>
    </div>
  );
}

/** The bonus strip; nothing when the place sells no voucher and takes no
 *  bids (and on a Google-only row, which sells nothing). */
export function CardBonusStrip({
  place,
  className,
  big = false,
}: {
  place: Place;
  className?: string;
  big?: boolean;
}) {
  const t = useT();
  const bonuses = isGoogleOnlyPlace(place) ? [] : cardOfferBoxes(place);
  if (bonuses.length === 0) return null;
  return (
    <div
      className={cn(
        "grid gap-2",
        bonuses.length === 2 ? "grid-cols-2" : "grid-cols-1",
        className,
      )}
      data-bonus-strip
    >
      {bonuses.map((bonus) => {
        const pct = bonusPctWords(bonus.pct);
        const label = t(
          bonus.key === "buy" ? "home.card.buyBonus" : "home.card.bidBonus",
        );
        return (
          <button
            key={bonus.key}
            type="button"
            onClick={() => openAppDialog("discounts", place.name)}
            aria-label={t("home.card.creditsInApp", {
              words: `${pct} ${label}`,
              place: place.name,
            })}
            className={cn(
              CELL,
              LIVE,
              BONUS_TONE[bonus.key],
              "items-baseline gap-1.5",
              big && BIG,
            )}
            data-bonus-button={bonus.key}
          >
            <span
              className={cn(
                "text-[20px] font-bold tabular-nums",
                big ? "leading-10 lg:text-[22px]" : "leading-9",
              )}
            >
              {pct}
            </span>
            <span
              className={cn(
                "truncate text-[12px] font-semibold",
                big ? "leading-10 lg:text-[13px]" : "leading-9",
              )}
            >
              {label}
            </span>
          </button>
        );
      })}
    </div>
  );
}

/** Reserve while the catalog loads. */
export function SearchRowButtonsSkeleton({
  className,
}: {
  className?: string;
}) {
  return (
    <div className={cn("grid grid-cols-1", className)} aria-hidden>
      <Skeleton className="h-10 rounded-(--ds-radius-sm)" />
    </div>
  );
}
