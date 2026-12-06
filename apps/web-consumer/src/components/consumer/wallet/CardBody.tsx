"use client";

import { brandLabel, expiryLabel, type SavedCard } from "@/lib/api/cards";
import { cardFace } from "@/components/shared/card-brand-marks";
import { cn } from "@/lib/utils";
import { SECONDARY } from "./wallet-buttons";

// A SAVED CARD, FULL SCREEN (Pato, MESITA-3533): opened from Payment
// methods. A place's credit is a page of its own, /wallet/place/<placeId>
// (PlaceCredit.tsx, MESITA-3614).

/** A saved card (MESITA-3523): what Stripe told us about it, and Remove.
 *  A card a Premier plan renews with says so and offers no Remove. */
export function CardBody({ card, onRemove }: { card: SavedCard; onRemove?: () => void }) {
  const face = cardFace(card.brand, brandLabel(card.brand));
  return (
    <>
      <div className={cn("flex aspect-[1.586/1] w-full flex-col justify-between rounded-2xl p-5", face.className)} style={face.style}>
        {face.mark}
        <div>
          <p className="text-xl font-semibold tabular-nums">•••• {card.last4}</p>
          <p className="mt-0.5 text-sm tabular-nums opacity-70">Expires {expiryLabel(card)}</p>
        </div>
      </div>
      <div className="mt-4 flex flex-col gap-3 text-sm leading-relaxed">
        <p>Saved on your Mesita account. Stripe keeps the card number; Mesita only sees the last four digits.</p>
        {card.in_use ? <p data-card-in-use>This card pays your Premier plan. To remove it, change the plan&apos;s card first.</p> : null}
      </div>
      {card.in_use || !onRemove ? null : (
        <button
          type="button"
          onClick={onRemove}
          className={`${SECONDARY} mt-5`}
          data-card-remove
        >
          Remove card
        </button>
      )}
    </>
  );
}
