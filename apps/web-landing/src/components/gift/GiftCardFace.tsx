"use client";

import { SizedImg } from "@mesita/place-profile";
import { useT } from "@/i18n/useT";
import { cn } from "@/lib/utils";

// THE PACKED GIFT CARD on the gift page /g/<token> (MESITA-6439), the design
// system's CardFace for a gift: `ink`, wrapped in one pink ribbon down its
// right third and one across its middle, with a bow where they cross. The
// place's photo and name sit above the ribbon, the amount and "Gift Card"
// under it, clear of the band.

function Bow() {
  return (
    <svg viewBox="0 0 48 32" className="fill-ds-tint h-8 w-12" aria-hidden>
      <path
        d="M24 16 C 14 2, 2 4, 4 14 C 6 22, 16 20, 24 16 Z"
      />
      <path
        d="M24 16 C 34 2, 46 4, 44 14 C 42 22, 32 20, 24 16 Z"
      />
      <path d="M22 17 L 16 30 L 20 29 L 24 18 Z" />
      <path d="M26 17 L 32 30 L 28 29 L 24 18 Z" />
      <circle cx="24" cy="16" r="4.5" />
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
      className={cn(
        "rounded-ds-xl bg-ds-ink text-ds-on-dark shadow-ds-float relative mx-auto aspect-[1.586] w-3/4 max-w-xs shrink-0 overflow-hidden p-4",
        claimed && "opacity-70 grayscale",
      )}
      data-gift-card
    >
      {/* The ribbon: down the right third, across the middle. */}
      <span
        className="bg-ds-tint pointer-events-none absolute inset-y-0 right-[22%] w-3.5"
        aria-hidden
      />
      <span
        className="bg-ds-tint pointer-events-none absolute inset-x-0 top-[46%] h-3.5 -translate-y-1/2"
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
          className={cn(
            "text-ds-title-2 font-semibold tabular-nums",
            claimed && "line-through",
          )}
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
