"use client";

import { useEffect, useState } from "react";
import { Heart, Share2 } from "lucide-react";

import type { OfferInput } from "@mesita/place-profile";
import { VOUCHER_TONE } from "@mesita/place-profile/lib/offers";
import type { Place } from "@/lib/api/places";
import { isGoogleOnlyPlace } from "@/lib/place-placeholder";
import { placeShareUrl } from "@/lib/place-route";
import { cn } from "@/lib/utils";
import { useT } from "@/i18n/useT";
import { openAppDialog } from "../app/open-app-dialogs";
import { OffLock } from "../home/place-card";
import { cardOfferBoxes, listCardReservable } from "../home/offer-button";
import { Skeleton } from "../home/Skeleton";

// A DISCOVER CARD'S FOUR BUTTONS (MESITA-6690, Pato 2026-12-11), Like · Share
// over Reserve · Discounts, two by two:
// - Share works on the web: the system share sheet, else the link copied
//   (https://mesita.ai/place/<slug>).
// - Like, grey, opens the Get the app modal: liking needs an account.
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
const GREY = "bg-soft text-foreground hover:bg-muted";
const OFF = "bg-muted text-muted-foreground cursor-not-allowed";
const ICON = "h-3 w-3 shrink-0";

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

function Blocked({ children }: { children: React.ReactNode }) {
  return (
    <button type="button" disabled className={cn(CELL, OFF)}>
      <OffLock className="mr-0 h-3 w-3" />
      <span className="truncate">{children}</span>
    </button>
  );
}

/** Like · Share over Reserve · Discounts. */
export function SearchRowButtons({
  place,
  className,
}: {
  place: Place;
  className?: string;
}) {
  const t = useT();
  const shareUrl = placeShareUrl(place);
  const { reservable, creditsPct } = searchRowOffers(place);
  const discounts = t("home.card.discounts");
  const [copied, setCopied] = useState(false);
  useEffect(() => {
    if (!copied) return;
    const timer = setTimeout(() => setCopied(false), 1800);
    return () => clearTimeout(timer);
  }, [copied]);
  const share = async () => {
    try {
      if (typeof navigator.share === "function") {
        await navigator.share({ title: place.name, url: shareUrl });
        return;
      }
    } catch (err) {
      // The guest closed the sheet: nothing to do.
      if (err instanceof DOMException && err.name === "AbortError") return;
    }
    try {
      await navigator.clipboard.writeText(shareUrl);
      setCopied(true);
    } catch {
      window.prompt(t("home.card.copyPrompt"), shareUrl);
    }
  };
  return (
    <div className={cn("grid grid-cols-2 gap-1.5", className)} data-row-buttons>
      <button
        type="button"
        onClick={() => openAppDialog("app")}
        aria-label={t("home.card.likeInApp", { place: place.name })}
        className={cn(CELL, LIVE, GREY)}
        data-tile-save
      >
        <Heart className={ICON} strokeWidth={2.25} aria-hidden />
        <span className="truncate">{t("home.card.like")}</span>
      </button>
      <button
        type="button"
        onClick={() => void share()}
        aria-label={t("home.card.shareSpoken", { place: place.name })}
        className={cn(CELL, LIVE, GREY)}
        data-tile-share
      >
        <Share2 className={ICON} strokeWidth={2.25} aria-hidden />
        <span aria-live="polite" className="truncate">
          {copied ? t("home.card.copied") : t("home.card.share")}
        </span>
      </button>
      {reservable ? (
        <button
          type="button"
          onClick={() => openAppDialog("reserve", place.name)}
          aria-label={t("home.card.reserveInApp", { place: place.name })}
          className={cn(CELL, LIVE, "bg-reserve text-reserve-foreground")}
          data-tile-reserve
        >
          Reserve
        </button>
      ) : (
        <Blocked>Reserve</Blocked>
      )}
      {creditsPct !== null ? (
        <button
          type="button"
          onClick={() => openAppDialog("discounts", place.name)}
          aria-label={t("home.card.creditsInApp", {
            words: `${discounts} +${creditsPct}%`,
            place: place.name,
          })}
          className={cn(CELL, LIVE, VOUCHER_TONE.voucher_1000)}
          data-tile-bonus
        >
          <span className="truncate">{discounts}</span>
        </button>
      ) : (
        <Blocked>{discounts}</Blocked>
      )}
    </div>
  );
}

/** The four buttons while the catalog loads. */
export function SearchRowButtonsSkeleton({
  className,
}: {
  className?: string;
}) {
  return (
    <div className={cn("grid grid-cols-2 gap-1.5", className)} aria-hidden>
      {[0, 1, 2, 3].map((i) => (
        <Skeleton key={i} className="h-9 rounded-[10px]" />
      ))}
    </div>
  );
}
