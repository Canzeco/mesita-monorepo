"use client";

import { PremierRosette, type OfferInput } from "@mesita/place-profile";
import {
  prepayPreviewPct,
  previewVoucherOf,
  VOUCHER_TONE,
} from "@mesita/place-profile/lib/offers";
import { useT } from "@/i18n/useT";
import { cn } from "@/lib/utils";
import { CARD_BUTTON_BOX } from "./place-grid-classes";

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
 *  "Descuentos", "Descontos"). The search row (SearchRowButtons) reads it with `t()`. The key
 *  stays `prepay`. */
type CardOfferBox = {
  key: "prepay";
  pct: number;
  tone: string;
  voucher: string;
};

/** ONE SOURCE FOR A CARD'S OFFER (MESITA-5129): the first voucher this
 *  guest can buy here, only while vouchers are on sale (MESITA-5134). */
export function cardOfferBoxes(
  offers: OfferInput | null | undefined,
): CardOfferBox[] {
  if (!offers) return [];
  const lead = previewVoucherOf(offers);
  const prepay = prepayPreviewPct(offers);
  return lead && prepay > 0
    ? [
        {
          key: "prepay",
          pct: prepay,
          tone: VOUCHER_TONE.voucher_1000,
          voucher: lead,
        },
      ]
    : [];
}

/** A list card may show Reserve (MESITA-5021): the switch on and a phone on
 *  the row; a missing flag is not a yes. */
export function listCardReservable(place: {
  reservations_enabled?: boolean | null;
  phone?: string | null;
}): boolean {
  return (
    place.reservations_enabled === true && (place.phone ?? "").trim() !== ""
  );
}

/** A Premier place on a card: the gold pill at the photo's top-left, Like's
 *  width, (100% − 25px) / 2, and its 32px (MESITA-5090, MESITA-5117). It
 *  says "Premier" (MESITA-6389, the phone's place.premierTag). A label: a tap
 *  falls through to the photo.
 *
 *  `variant="grid"`: Home's grid card on the Round 4 board (MESITA-6573), a
 *  plain white pill 10px in from the photo's top-left, 11px bold ink words,
 *  no rosette, as wide as its word. Search and the phone row keep the gold
 *  default. */
export function PremierPill({
  className,
  variant = "gold",
}: {
  className?: string;
  variant?: "gold" | "grid";
}) {
  const t = useT();
  if (variant === "grid")
    return (
      <p
        className={cn(
          "bg-ds-paper text-ds-ink pointer-events-none absolute top-2.5 left-2.5 z-10 flex h-6 items-center rounded-full px-3 font-sans text-[11px] font-bold",
          className,
        )}
        data-card-premier
      >
        <span className="truncate">{t("home.card.premierTag")}</span>
      </p>
    );
  return (
    <p
      className={cn(
        CARD_BUTTON_BOX,
        "border-ds-ink bg-ds-premier-gold text-ds-ink pointer-events-none absolute top-2 left-2 z-10 flex w-[calc((100%-25px)/2)] items-center justify-center gap-2 border px-3 font-sans text-[15px]/5 font-semibold",
        className,
      )}
      data-card-premier
    >
      <PremierRosette
        className="h-4 w-4 shrink-0"
        fill="#141414"
        check="#fff"
        decorative
      />
      <span className="truncate">{t("home.card.premierTag")}</span>
    </p>
  );
}
