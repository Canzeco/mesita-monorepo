"use client";

import { CalendarCheck } from "lucide-react";
import type { Place } from "@/lib/api/places";
import { isGoogleOnlyPlace } from "@/lib/place-placeholder";
import { useCapabilities } from "@/lib/use-capabilities";
import { appBuyHref } from "@/lib/app-site";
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
// - ADD TO WALLET, directly under Reserve, with its width, height, corner
//   and font: green with dark words (Pato, 2026-12-30, MESITA-8152; it read
//   "+10% Buy Bonus"). Only a Mesita Partner that sells vouchers has it.
// - A HIDDEN PRODUCT HAS NO BUTTON (MESITA-7700, Admin console ›
//   Capabilities): Reservations off, no Reserve; Payments off, no Add
//   to Wallet; both off, nothing is drawn.
// - Reserve opens the app modal naming the place (AppDialogs). Add to
//   Wallet leaves for that place's vouchers at app.mesita.ai (MESITA-8148):
//   the web sells nothing.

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
/** The bonus colour, the design system's: voucher green under dark words
 *  (MESITA-7673). */
const BONUS_TONE = "bg-(--ds-buy-credits) text-(--ds-on-buy-credits)";
/** Reserve's words, and a bonus label's. */
const WORD = "text-[12px] font-semibold";
const BIG_WORD = "lg:text-[13px]";

/** Reserve, then Add to Wallet under it; Reserve is always in colour,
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
        <button
          type="button"
          onClick={() => window.location.assign(appBuyHref(place.id))}
          aria-label={t("home.card.creditsInApp", {
            words: t("guest.search.addToWallet"),
            place: place.name,
          })}
          className={cn(CELL, LIVE, BONUS_TONE, WORD, big && BIG, big && BIG_WORD)}
          data-add-to-wallet
        >
          <span className="truncate">{t("guest.search.addToWallet")}</span>
        </button>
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
