"use client";

import Link from "next/link";

import { PremierRosette, type OfferInput } from "@mesita/place-profile";
import { prepayPreviewPct, previewVoucherOf, VOUCHER_TONE } from "@mesita/place-profile/lib/offers";
import { APP_PAGE } from "@/lib/anonymous";
import { useT } from "@/i18n/useT";
import { cn } from "@/lib/utils";
import { openAppDialog } from "../app/open-app-dialogs";
import { CARD_BUTTON_BOX, GRID_BUTTON_BOX } from "./place-grid-classes";

// THE CARD'S OFFER AND RESERVE ROW, imported from the old guest web's
// consumer/offer-button.tsx for Home on mesita.ai (MESITA-6436) and brought
// to the phone's card (apps/mobile discovery/components/place-card.tsx):
// the green cell says Discounts in the visitor's language
// (`home.card.discounts`, MESITA-6563 and MESITA-6579). Both cells are always
// drawn, their word alone; one the place does not offer is grey and disabled
// (MESITA-6611, MESITA-6629). A visitor can do
// neither on the web: both cells wear the small phone mark in their corner
// and open the download page, /app. The rotating OfferButton, the percent
// box and the offer_chip_tap event are gone (no new tracking on the web).

/** The card's word is `home.card.discounts` (MESITA-6563 made it
 *  "Discounts", Pato 2026-12-10; MESITA-6579 gave it the visitor's language:
 *  "Descuentos", "Descontos"). PlaceBannerRow reads it with `t()`. The key
 *  stays `prepay`. */
type CardOfferBox = { key: "prepay"; pct: number; tone: string; voucher: string };

/** ONE SOURCE FOR A CARD'S OFFER (MESITA-5129): the first voucher this
 *  guest can buy here, only while vouchers are on sale (MESITA-5134). */
export function cardOfferBoxes(offers: OfferInput | null | undefined): CardOfferBox[] {
  if (!offers) return [];
  const lead = previewVoucherOf(offers);
  const prepay = prepayPreviewPct(offers);
  return lead && prepay > 0
    ? [{ key: "prepay", pct: prepay, tone: VOUCHER_TONE.voucher_1000, voucher: lead }]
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

/** Reserve and Discounts are black with white words on the guest web
 *  (MESITA-6918, Pato: "make the buttons for reserve and discount black"). */
const INK_CELL = "bg-[#141414] text-white";

/** One still cell: a mark and a word, centred, never wrapped; 3px inside. */
const BANNER_CELL =
  "pointer-events-auto relative flex min-w-0 items-center justify-center gap-1 px-[3px] font-sans text-xs font-semibold whitespace-nowrap focus-visible:ring-primary outline-none focus-visible:ring-2 transition hover:opacity-90 active:scale-[0.99]";

/** The grid card's cell (MESITA-6611's canvas): 14px bold in a 44px pill. */
const GRID_CELL =
  "pointer-events-auto relative flex min-w-0 items-center justify-center px-2 font-sans text-sm font-bold whitespace-nowrap focus-visible:ring-primary outline-none focus-visible:ring-2 focus-visible:ring-offset-2 transition hover:opacity-90 active:scale-[0.99]";

/** RESERVE | DISCOUNTS ON ONE ROW (MESITA-5348): two equal halves 8px
 *  apart. Red Reserve, green Discounts. BOTH cells always, in the same spot
 *  on every card, always live since MESITA-6738 (once: one the place did not offer was grey; never
 *  hidden (Pato: "if no reserve nor credits, put that button disabled";
 *  MESITA-6611 on the wide card, MESITA-6629 on the phone row).
 *  `size="grid"`: Home's wide card (MESITA-6611's canvas): 44px round pills,
 *  14px bold words, no marks; the gap comes from `className`. The default
 *  `card` is the phone row's: two cells share the row, so no icon marks
 *  (MESITA-5539); a live cell wears the small phone mark. */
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
  const box = cardOfferBoxes(offers)[0] ?? null;
  const word = t("home.card.discounts");
  if (size === "grid") return <GridOfferPair name={name} reservable={reservable} box={box} className={className} />;
  const cell = cn(CARD_BUTTON_BOX, BANNER_CELL);
  const kinds = [...(reservable ? ["reserve"] : []), ...(box ? [box.key] : [])];
  return (
    <div className={cn("grid w-full grid-cols-2", className)} data-place-banner={kinds.join("-") || "none"}>
      {(
        <Link
          href={APP_PAGE}
          aria-label={t("home.card.reserveInApp", { place: name })}
          className={cn(cell, INK_CELL)}
          data-tile-reserve
          onClick={(event) => {
            event.preventDefault();
            openAppDialog("reserve", name);
          }}
        >
          Reserve
        </Link>
      )}
      {(
        <Link
          href={APP_PAGE}
          aria-label={t("home.card.creditsInApp", { words: box ? `${word} +${box.pct}%` : word, place: name })}
          className={cn(cell, INK_CELL)}
          data-tile-bonus
          onClick={(event) => {
            event.preventDefault();
            openAppDialog("discounts", name);
          }}
          data-card-offer={box?.key}
        >
          <span className="truncate">{word}</span>
        </Link>
      )}
    </div>
  );
}

/** Home's wide card's Reserve | Discounts: both cells always (MESITA-6611),
 *  always in colour and live (MESITA-6738): the app says the rest. */
function GridOfferPair({
  name,
  reservable,
  box,
  className,
}: {
  name: string;
  reservable: boolean;
  box: CardOfferBox | null;
  className?: string;
}) {
  const t = useT();
  const word = t("home.card.discounts");
  const cell = cn(GRID_BUTTON_BOX, GRID_CELL);
  const kinds = [...(reservable ? ["reserve"] : []), ...(box ? [box.key] : [])];
  return (
    <div className={cn("grid w-full grid-cols-2", className)} data-place-banner={kinds.join("-") || "none"}>
      {(
        <Link
          href={APP_PAGE}
          aria-label={t("home.card.reserveInApp", { place: name })}
          className={cn(cell, INK_CELL)}
          data-tile-reserve
          onClick={(event) => {
            event.preventDefault();
            openAppDialog("reserve", name);
          }}
        >
          Reserve
        </Link>
      )}
      {(
        <Link
          href={APP_PAGE}
          aria-label={t("home.card.creditsInApp", { words: box ? `${word} +${box.pct}%` : word, place: name })}
          className={cn(cell, INK_CELL)}
          data-tile-bonus
          onClick={(event) => {
            event.preventDefault();
            openAppDialog("discounts", name);
          }}
          data-card-offer={box?.key}
        >
          <span className="truncate">{word}</span>
        </Link>
      )}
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
