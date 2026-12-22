"use client";

import { CalendarCheck } from "lucide-react";
import { bonusPctWords } from "@mesita/place-profile/lib/offers";
import type { Place } from "@/lib/api/places";
import { isGoogleOnlyPlace } from "@/lib/place-placeholder";
import { useCapabilities } from "@/lib/use-capabilities";
import { cn } from "@/lib/utils";
import { useT } from "@/i18n/useT";
import { openAppDialog } from "../app/open-app-dialogs";
import { cardOfferBoxes } from "../home/offer-button";
import { Skeleton } from "../home/Skeleton";

// A DISCOVER CARD'S BUTTONS (MESITA-7673, Pato 2026-12-22: the bonus strip
// under the photo of MESITA-7659 was "very ugly"), one column in the card's
// details:
// - RESERVE, black, the column's full width. Never locked (MESITA-6738): a
//   place that takes no reservations still shows it; the app says the rest.
// - THE BONUS BUTTONS, directly under Reserve, with its width, height,
//   corner and gap: Buy Bonus green at the left, Bid Bonus blue at the
//   right, two equal halves; one alone takes the column's full width. Each
//   is a big percent and a smaller label on one baseline, centred, in
//   Reserve's font: "+20% Buy Bonus". White words on blue, dark on green.
//   Where a half is too narrow for the label it says "Buy" or "Bid" alone.
//   Buy shows the highest bonus among the vouchers the place sells, Bid the
//   bonus a bid starts at. No vouchers, no Buy; no bids, no Bid; neither,
//   no row. No Pay Bill here.
// - A HIDDEN PRODUCT HAS NO BUTTON (MESITA-7700, Admin console ›
//   Capabilities): Reservations off, no Reserve; Payments off, no bonus
//   buttons; both off, nothing is drawn.
// - Every button opens the app modal naming the place (AppDialogs): the web
//   sells nothing.

/** One button's box: 32px on the map card (Home's card button), centred,
 *  never wrapped. */
const CELL =
  "flex h-8 min-w-0 items-center justify-center rounded-(--ds-radius-sm) px-2 whitespace-nowrap outline-none";
const LIVE =
  "transition hover:opacity-90 active:scale-[0.99] focus-visible:ring-primary focus-visible:ring-2";
/** The places column's size, 40px (MESITA-6711, MESITA-7403). */
const BIG = "h-10";
/** Reserve is black (Pato, 2026-12-21, MESITA-7649), on every card. */
const DARK = "bg-(--ds-ink) text-(--ds-on-dark)";
/** The bonus colours, the design system's: voucher green under dark words,
 *  bid blue under white (MESITA-7673). */
const BONUS_TONE = {
  buy: "bg-(--ds-buy-credits) text-(--ds-on-buy-credits)",
  bid: "bg-(--ds-bid-credits) text-(--ds-on-bid-credits)",
} as const;
/** Reserve's words, and a bonus label's. */
const WORD = "text-[12px] font-semibold";
const BIG_WORD = "lg:text-[13px]";

/** Reserve, then the bonus buttons under it; Reserve is always in colour,
 *  never locked (MESITA-6738). */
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
  const caps = useCapabilities();
  const bonuses =
    !caps.payments || isGoogleOnlyPlace(place) ? [] : cardOfferBoxes(place);
  if (!caps.reservations && bonuses.length === 0) return null;
  return (
    <div className={cn("flex flex-col gap-2", className)} data-row-buttons>
      {caps.reservations ? (
        <button
          type="button"
          onClick={() => openAppDialog("reserve", place.name)}
          aria-label={t("home.card.reserveInApp", { place: place.name })}
          className={cn(CELL, LIVE, DARK, WORD, "gap-1", big && BIG, big && BIG_WORD)}
          data-tile-reserve
        >
          <CalendarCheck
            aria-hidden
            strokeWidth={2.25}
            className={cn("size-3.5 shrink-0", big && "size-4")}
          />
          <span className="truncate">{t("common.label.reserve")}</span>
        </button>
      ) : null}
      {bonuses.length > 0 ? (
        <div
          className={cn(
            "grid gap-2",
            bonuses.length === 2 ? "grid-cols-2" : "grid-cols-1",
          )}
          data-bonus-row
        >
          {bonuses.map((bonus) => {
            const pct = bonusPctWords(bonus.pct);
            const label = t(
              bonus.key === "buy" ? "home.card.buyBonus" : "home.card.bidBonus",
            );
            // "Buy Bonus": the first word always, the rest where it fits.
            const [first, ...rest] = label.split(" ");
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
                  "@container items-baseline gap-1 px-1",
                  big && BIG,
                )}
                data-bonus-button={bonus.key}
              >
                <span
                  className={cn(
                    "text-[16px] font-bold tabular-nums",
                    big ? "leading-10 lg:text-[18px]" : "leading-8",
                  )}
                >
                  {pct}
                </span>
                <span
                  className={cn(
                    WORD,
                    big ? cn("leading-10", BIG_WORD) : "leading-8",
                  )}
                >
                  {first}
                  {rest.length > 0 ? (
                    <span className="hidden @min-[7.25rem]:inline">
                      {" "}
                      {rest.join(" ")}
                    </span>
                  ) : null}
                </span>
              </button>
            );
          })}
        </div>
      ) : null}
    </div>
  );
}

/** Reserve and the bonus row while the catalog loads. */
export function SearchRowButtonsSkeleton({
  className,
  big = false,
}: {
  className?: string;
  big?: boolean;
}) {
  return (
    <div className={cn("flex flex-col gap-2", className)} aria-hidden>
      {[0, 1].map((i) => (
        <Skeleton
          key={i}
          className={cn("rounded-(--ds-radius-sm)", big ? "h-10" : "h-8")}
        />
      ))}
    </div>
  );
}
