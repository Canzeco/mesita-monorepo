"use client";

import { useEffect, useState } from "react";
import Link from "next/link";
import { Heart, Lock, Share2, Smartphone } from "lucide-react";
import { APP_PAGE } from "@/lib/anonymous";
import { useT } from "@/i18n/useT";
import type { Place } from "@/lib/api/places";
import { enrichPlaceOverview } from "@/lib/adapters/enrich-overview";
import { formatPlacePriceLevelSymbols } from "@mesita/place-profile/lib/place-price";
import { CARD_ACTIONS_ROW, CARD_BUTTON_BOX, GRID_BUTTON_BOX } from "./place-grid-classes";
import { cn, formatCompactCount, formatKm, formatRating } from "@/lib/utils";

// Imported from the old guest web's consumer/place-card.tsx for Home on
// mesita.ai (MESITA-6436).
//
// THE PREVIEW CARD'S ROWS AND BUTTONS, ONE SOURCE (MESITA-2668): the Home
// tile and the Search map card print the same facts the same way (Pato,
// MESITA-2651: "the preview must show the same preview information").
//
// ONE TYPE SCALE (MESITA-2645): Inter, 14px on a 20px line, every row full
// ink (MESITA-2665). MESITA-5041: the icons are ink too. Reserve and
// Discounts are the only color on a card.

function readableKind(place: Place): string | null {
  const raw = place.category_label ?? place.category;
  if (!raw || raw.trim().toLowerCase() === "undefined") return null;
  return raw;
}

export type CardFacts = {
  /** The category alone, and the $$ alone (MESITA-2673). */
  kind: string | null;
  price: string | null;
  rating: string | null;
  reviews: string | null;
  /** true open, false closed, null unknown (no Open or Closed on the card). */
  open: boolean | null;
  distance: string | null;
};

export function cardFacts(place: Place): CardFacts {
  // The same real-data mapper the detail Overview reads (MESITA-2371): stars,
  // review count, price, open state — a missing cell hides.
  const o = enrichPlaceOverview(place);
  // PRICE FOR DUMMIES (Pato, MESITA-2645: "price must be price range for
  // dummies ($, $$, $$$, $$$$)"): never "MX$200–300" on a card. The place
  // screen keeps the range.
  const price = formatPlacePriceLevelSymbols(place.price_level);
  return {
    kind: readableKind(place),
    price: price || null,
    rating: formatRating(o.google_rating),
    reviews:
      typeof o.google_count === "number" && o.google_count > 0
        ? formatCompactCount(o.google_count)
        : null,
    open: o.open_now ?? null,
    distance:
      typeof place.distance_km === "number" && place.distance_km > 0
        ? formatKm(place.distance_km)
        : null,
  };
}

// The place screen's action tile, on one line (MESITA-2650): the border grey
// at 60% (the phone's cardButton #e9e9e9), CARD_BUTTON_BOX, 14px ink; an
// invisible 6px extension above and below keeps the 44px touch floor.
const CARD_BUTTON = `${CARD_BUTTON_BOX} bg-border/60 text-foreground hover:bg-border/80 relative flex after:absolute after:inset-x-0 after:-inset-y-1.5 min-w-0 items-center justify-center gap-1.5 px-2 font-sans text-sm font-normal transition active:scale-[0.99] focus-visible:ring-primary outline-none focus-visible:ring-2`;
/** Home's wide card (MESITA-6611's canvas): 44px #f2f2f2 pills, 14px
 *  semibold ink words, an 18px mark, 8px apart. */
const GRID_CARD_BUTTON = `${GRID_BUTTON_BOX} bg-[#f2f2f2] text-[#141414] hover:bg-[#e6e6e6] relative flex min-w-0 items-center justify-center gap-1.5 px-2 font-sans text-sm font-semibold transition active:scale-[0.99] focus-visible:ring-primary outline-none focus-visible:ring-2 focus-visible:ring-offset-2`;

/**
 * LIKE AND SHARE, side by side (MESITA-2650; the phone's CardButton pair).
 * On the web (MESITA-6436) a visitor cannot like: Like wears the small phone
 * mark and opens the download page, /app. Share works here: the browser's
 * share sheet, else the address is copied, the place's own
 * https://mesita.ai/place/<slug> (the address the phone shares).
 */
export function CardActions({
  name,
  shareUrl,
  className,
  size = "card",
}: {
  name: string;
  shareUrl: string;
  className?: string;
  /** `grid`: Home's wide card (MESITA-6611), 44px grey pills, 18px marks,
   *  no phone mark; `card` the phone row's and Search's. */
  size?: "card" | "grid";
}) {
  const t = useT();
  const grid = size === "grid";
  const mark = grid ? "h-[18px] w-[18px] shrink-0" : "h-3.5 w-3.5 shrink-0";
  const [copied, setCopied] = useState(false);
  useEffect(() => {
    if (!copied) return;
    const timer = setTimeout(() => setCopied(false), 1800);
    return () => clearTimeout(timer);
  }, [copied]);
  const share = async () => {
    try {
      if (typeof navigator.share === "function") {
        await navigator.share({ title: name, url: shareUrl });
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
    <div className={cn(CARD_ACTIONS_ROW, className)} data-tile-actions>
      <Link
        href={APP_PAGE}
        aria-label={t("home.card.likeInApp", { place: name })}
        className={grid ? GRID_CARD_BUTTON : CARD_BUTTON}
        data-tile-save
      >
        <Heart className={mark} strokeWidth={2} aria-hidden />
        {t("home.card.like")}
      </Link>
      <button
        type="button"
        onClick={() => void share()}
        aria-label={t("home.card.shareSpoken", { place: name })}
        className={grid ? GRID_CARD_BUTTON : CARD_BUTTON}
        data-tile-share
      >
        <Share2 className={mark} strokeWidth={2} aria-hidden />
        <span aria-live="polite">{copied ? t("home.card.copied") : t("home.card.share")}</span>
      </button>
    </div>
  );
}

/** THE LOCK (MESITA-6665, Pato: "if reserve and discount not enabled, use a
 *  lock or something"): a greyed Reserve or Discounts button the place does
 *  not offer wears it before its word. */
export function OffLock({ className }: { className?: string }) {
  return <Lock className={cn("mr-1.5 h-3.5 w-3.5 shrink-0", className)} strokeWidth={2.25} aria-hidden />;
}

/** THE SMALL PHONE MARK (MESITA-6431): Reserve and Buy Credits, which the web
 *  cannot do, stay visible with this mark and open /app. Like lost it
 *  (MESITA-6665, Pato: "in like remove the phone icon"). */
export function AppMark({ className }: { className?: string }) {
  return <Smartphone className={cn("h-3 w-3 shrink-0 opacity-70", className)} strokeWidth={2.25} aria-hidden />;
}
