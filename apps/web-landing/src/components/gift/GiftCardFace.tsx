"use client";

import { SizedImg } from "@mesita/place-profile";
import { useT } from "@/i18n/useT";

// THE PACKED GIFT CARD, imported for the gift page /g/<token> by MESITA-6439
// from the old guest web (f89818baa^; the phone's gift-card-face.tsx is the
// same face). (MESITA-4333, Pato: "not sending, but pack them …
// pack credits inside a box, then send the gift to one friend … show a gift
// card or be illustrative"). A gift's red and gold (MESITA-4352, Pato: "why
// white?? use standard red and yellow gift colors"): a red face wrapped in
// one gold ribbon down its right third and one across its middle, a gold bow
// where they cross. Deep and quiet (MESITA-4371, Pato: "use a bit less
// repulsive colors for the gift card"; picked A of four): a wine face and a
// champagne-gold ribbon, not Tailwind's bright red and amber. The place's photo and name sit
// above the ribbon, the amount and "Gift Card" under it, clear of the band.

function Bow() {
  return (
    <svg viewBox="0 0 48 32" className="h-8 w-12 drop-shadow-sm" aria-hidden>
      <path
        d="M24 16 C 14 2, 2 4, 4 14 C 6 22, 16 20, 24 16 Z"
        fill="#e3c48a"
      />
      <path
        d="M24 16 C 34 2, 46 4, 44 14 C 42 22, 32 20, 24 16 Z"
        fill="#e3c48a"
      />
      <path d="M22 17 L 16 30 L 20 29 L 24 18 Z" fill="#e3c48a" />
      <path d="M26 17 L 32 30 L 28 29 L 24 18 Z" fill="#e3c48a" />
      <circle cx="24" cy="16" r="4.5" fill="#e3c48a" stroke="#a8854f" />
    </svg>
  );
}

export function GiftCardFace({
  name,
  photo,
  amount,
  claimed = false,
}: {
  name: string;
  photo: string | null;
  /** Formatted, "MX$200". */
  amount: string;
  /** A received gift: the amount struck through and the face greyed, as
   *  the link card draws it (MESITA-4367). */
  claimed?: boolean;
}) {
  const t = useT();
  return (
    <div
      role="img"
      aria-label={t("guest.gift.cardLabel", { amount, place: name })}
      className={`rounded-ds-lg from-ds-gift-credits-ink to-ds-ink text-ds-on-dark relative mx-auto aspect-[1.586] w-3/4 max-w-xs shrink-0 overflow-hidden bg-gradient-to-br p-4 shadow-ds-float${claimed ? "opacity-70 grayscale" : ""}`}
      data-gift-card
    >
      {/* The ribbon: down the right third, across the middle. */}
      <span
        className="from-ds-premier-gold to-ds-premier-gold pointer-events-none absolute inset-y-0 right-[22%] w-3.5 bg-gradient-to-b"
        aria-hidden
      />
      <span
        className="from-ds-premier-gold to-ds-premier-gold pointer-events-none absolute inset-x-0 top-[46%] h-3.5 -translate-y-1/2 bg-gradient-to-r"
        aria-hidden
      />
      <span
        className="pointer-events-none absolute top-[46%] right-[22%] translate-x-[calc(50%-0.4375rem)] -translate-y-1/2"
        aria-hidden
      >
        <Bow />
      </span>
      <div className="relative flex max-w-[66%] items-center gap-2" aria-hidden>
        <span className="border-ds-paper/70 bg-ds-paper/20 text-ds-caption-2 flex h-6 w-6 shrink-0 items-center justify-center overflow-hidden rounded-full border font-semibold">
          {photo ? (
            <SizedImg
              src={photo}
              size="thumb"
              alt=""
              className="h-full w-full object-cover"
            />
          ) : (
            (name ?? "?").trim().charAt(0).toUpperCase()
          )}
        </span>
        <span className="text-ds-caption-2 line-clamp-2 min-w-0 leading-tight font-semibold">
          {name}
        </span>
      </div>
      <div
        className="absolute bottom-4 left-4 flex flex-col items-start text-left"
        aria-hidden
      >
        <span
          className={`text-ds-title-2 leading-tight font-semibold tabular-nums${claimed ? "line-through" : ""}`}
        >
          {amount}
        </span>
        <span className="text-ds-eyebrow text-ds-on-dark-muted font-semibold uppercase">
          {t("common.label.giftCard")}
        </span>
      </div>
    </div>
  );
}
