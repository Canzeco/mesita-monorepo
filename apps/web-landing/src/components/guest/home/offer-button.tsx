"use client";

import Link from "next/link";
import { BadgePercent, CalendarCheck } from "lucide-react";

import { PremierRosette, type OfferInput } from "@mesita/place-profile";
import { prepayPreviewPct, previewVoucherOf, VOUCHER_TONE } from "@mesita/place-profile/lib/offers";
import { APP_PAGE } from "@/lib/anonymous";
import { useT } from "@/i18n/useT";
import { cn } from "@/lib/utils";
import { AppMark } from "./place-card";
import { CARD_BUTTON_BOX, GRID_BUTTON_BOX } from "./place-grid-classes";

// THE CARD'S OFFER AND RESERVE ROW, imported from the old guest web's
// consumer/offer-button.tsx for Home on mesita.ai (MESITA-6436) and brought
// to the phone's card (apps/mobile discovery/components/place-card.tsx):
// the green cell says "Buy Credits" (MESITA-5539; the phone kept it when the
// old web moved to "Offers", and the phone wins), a cell alone on the row
// keeps its mark, two sharing it are their word alone. A visitor can do
// neither on the web: both cells wear the small phone mark in their corner
// and open the download page, /app. The rotating OfferButton, the percent
// box and the offer_chip_tap event are gone (no new tracking on the web).

/** The card's word: "Discounts" (MESITA-6563, Pato 2026-12-10, logged on
 *  MESITA-6547; it was the phone's "Buy Credits"). The same in every
 *  language. The key stays `prepay`. */
const CARD_OFFER_WORD = "Discounts";

type CardOfferBox = { key: "prepay"; words: string; word: string; pct: number; tone: string; voucher: string };

/** ONE SOURCE FOR A CARD'S OFFER (MESITA-5129): the first voucher this
 *  guest can buy here, only while vouchers are on sale (MESITA-5134). */
export function cardOfferBoxes(offers: OfferInput | null | undefined): CardOfferBox[] {
  if (!offers) return [];
  const lead = previewVoucherOf(offers);
  const prepay = prepayPreviewPct(offers);
  return lead && prepay > 0
    ? [{ key: "prepay", words: `${CARD_OFFER_WORD} +${prepay}%`, word: CARD_OFFER_WORD, pct: prepay, tone: VOUCHER_TONE.voucher_1000, voucher: lead }]
    : [];
}

/** A list card may show Reserve (MESITA-5021): the switch on and a phone on
 *  the row; a missing flag is not a yes. */
export function listCardReservable(place: {
  reservations_enabled?: boolean | null;
  phone?: string | null;
}): boolean {
  return place.reservations_enabled === true && (place.phone ?? "").trim() !== "";
}

/** One still cell: a mark and a word, centred, never wrapped; 3px inside. */
const BANNER_CELL =
  "pointer-events-auto relative flex min-w-0 items-center justify-center gap-1 px-[3px] font-sans text-xs font-semibold whitespace-nowrap focus-visible:ring-primary outline-none focus-visible:ring-2 transition hover:opacity-90 active:scale-[0.99]";

/** The phone mark in a cell's top-right corner: it takes no width, so
 *  "Buy Credits" still fits half the row on a 375px phone. */
const CORNER_MARK = "absolute top-1 right-1 h-2.5 w-2.5";

/** The grid card's cell (the Round 4 board, MESITA-6573): 13px bold. */
const GRID_CELL =
  "pointer-events-auto relative flex min-w-0 items-center justify-center px-2 font-sans text-[13px] font-bold whitespace-nowrap focus-visible:ring-primary outline-none focus-visible:ring-2 focus-visible:ring-offset-2 transition hover:opacity-90 active:scale-[0.99]";

/** RESERVE | DISCOUNTS ON ONE ROW (MESITA-5348): two equal halves 8px
 *  apart, one alone takes the row. Red Reserve, green Discounts.
 *  `size="grid"`: Home's grid card on the Round 4 board (MESITA-6573), 38px
 *  boxes, 11px corners, 13px bold words, no leading marks and no phone mark
 *  in the corner; the gap comes from `className`. The default `card` is the
 *  phone row's and Search's, unchanged. */
export function PlaceBannerRow({
  name,
  offers,
  reservable,
  className,
  size = "card",
}: {
  name: string;
  /** The place's offers, for the Discounts cell; absent = none. */
  offers?: OfferInput | null;
  reservable: boolean;
  className?: string;
  size?: "card" | "grid";
}) {
  const t = useT();
  const boxes = cardOfferBoxes(offers);
  if (!reservable && boxes.length === 0) return null;
  const grid = size === "grid";
  const cell = grid ? cn(GRID_BUTTON_BOX, GRID_CELL) : cn(CARD_BUTTON_BOX, BANNER_CELL);
  // TWO CELLS, NO MARKS (MESITA-5539, the phone's `marks`); the grid card
  // wears none.
  const marks = !grid && !(reservable && boxes.length > 0);
  const kinds = [...(reservable ? ["reserve"] : []), ...boxes.map((b) => b.key)];
  return (
    <div className={cn("grid w-full auto-cols-fr grid-flow-col", className)} data-place-banner={kinds.join("-")}>
      {reservable ? (
        <Link
          href={APP_PAGE}
          aria-label={t("home.card.reserveInApp", { place: name })}
          className={cn(cell, "bg-reserve text-reserve-foreground")}
          data-tile-reserve
        >
          {marks ? <CalendarCheck className="h-4 w-4 shrink-0" aria-hidden /> : null}
          Reserve
          {grid ? null : <AppMark className={CORNER_MARK} />}
        </Link>
      ) : null}
      {boxes.map((b) => (
        <Link
          key={b.key}
          href={APP_PAGE}
          aria-label={t("home.card.creditsInApp", { words: b.words, place: name })}
          className={cn(cell, !grid && "gap-0.5", b.tone)}
          data-tile-bonus
          data-card-offer={b.key}
        >
          {marks ? <BadgePercent className="h-4 w-4 shrink-0" aria-hidden /> : null}
          {b.word}
          {grid ? null : <AppMark className={CORNER_MARK} />}
        </Link>
      ))}
    </div>
  );
}

/** A Premier place on a card: the gold pill at the photo's top-left, Like's
 *  width, (100% − 25px) / 2, and its 32px (MESITA-5090, MESITA-5117). It
 *  says "Promoted" (MESITA-6389, the phone's place.promoted). A label: a tap
 *  falls through to the photo.
 *
 *  `variant="grid"`: Home's grid card on the Round 4 board (MESITA-6573), a
 *  plain white pill 10px in from the photo's top-left, 11px bold ink words,
 *  no rosette, as wide as its word. Search and the phone row keep the gold
 *  default. */
export function PremierPill({ className, variant = "gold" }: { className?: string; variant?: "gold" | "grid" }) {
  const t = useT();
  if (variant === "grid")
    return (
      <p
        className={cn(
          "pointer-events-none absolute top-2.5 left-2.5 z-10 flex h-6 items-center rounded-full bg-white px-2.5 font-sans text-[11px] font-bold text-[#171717]",
          className,
        )}
        data-card-premier
      >
        <span className="truncate">{t("home.card.promoted")}</span>
      </p>
    );
  return (
    <p
      className={cn(
        CARD_BUTTON_BOX,
        "pointer-events-none absolute top-2 left-2 z-10 flex w-[calc((100%-25px)/2)] items-center justify-center gap-1.5 border border-[#141414] bg-[#E9C46A] px-2.5 font-sans text-sm font-semibold text-neutral-950",
        className,
      )}
      data-card-premier
    >
      <PremierRosette className="h-4 w-4 shrink-0" fill="#141414" check="#fff" decorative />
      <span className="truncate">{t("home.card.promoted")}</span>
    </p>
  );
}
