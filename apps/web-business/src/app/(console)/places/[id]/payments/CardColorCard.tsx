"use client";

// Prepaid Vouchers › Your card (MESITA-8097; Pato, 2026-12-28: "en prepaid se
// selecciona qué quieres de color"): the card a guest keeps of this place, as
// the phone draws it, and the eight colours it can wear. A tap saves at once,
// like the switches above it; a save that fails puts the old colour back and
// says why. Until the place is claimed the build picks it from its photo.

import { useState } from "react";
import { CARD_COLORS, type CardColor } from "@mesita/place-profile/lib/card-colors";
import { photoUrl } from "@mesita/place-profile/photo";
import { Card, CARD_TITLE_CLASS } from "@/components/shell/Page";
import { useT } from "@/i18n/useT";
import { type PlaceCardLook, setPlaceCardColor } from "@/lib/api/payments";
import { attempt } from "@/lib/attempt";
import { cn } from "@/lib/utils";

/** The design system's place-card-* grounds, written whole for Tailwind. */
const GROUND: Record<CardColor, string> = {
  pink: "bg-ds-place-card-pink",
  peach: "bg-ds-place-card-peach",
  yellow: "bg-ds-place-card-yellow",
  green: "bg-ds-place-card-green",
  teal: "bg-ds-place-card-teal",
  blue: "bg-ds-place-card-blue",
  lilac: "bg-ds-place-card-lilac",
  grey: "bg-ds-place-card-grey",
};
const NAME: Record<CardColor, string> = {
  pink: "offers.cardColorPink",
  peach: "offers.cardColorPeach",
  yellow: "offers.cardColorYellow",
  green: "offers.cardColorGreen",
  teal: "offers.cardColorTeal",
  blue: "offers.cardColorBlue",
  lilac: "offers.cardColorLilac",
  grey: "offers.cardColorGrey",
};

export function CardColorCard({ placeId, card, canEdit, onError }: { placeId: string; card: PlaceCardLook; canEdit: boolean; onError: (error: string | null) => void }) {
  const t = useT();
  const [color, setColor] = useState(card.color);
  const [saving, setSaving] = useState(false);

  async function pick(next: CardColor) {
    if (next === color || saving) return;
    const before = color;
    setColor(next);
    setSaving(true);
    onError(null);
    const r = await attempt(setPlaceCardColor(placeId, next));
    setSaving(false);
    if (r.ok) return;
    setColor(before);
    onError(r.error);
  }

  return (
    <Card className="flex flex-col gap-5">
      <div>
        <h2 id="card-color" className={CARD_TITLE_CLASS}>
          {t("offers.cardTitle")}
        </h2>
        <p className="text-muted-foreground mt-0.5 text-ds-subhead">{t("offers.cardSub")}</p>
      </div>
      <div className="flex flex-col gap-5 md:flex-row md:items-center md:gap-8">
        <div aria-hidden className={cn("flex h-48 w-full max-w-80 shrink-0 flex-col justify-between rounded-ds-xl p-4 text-ds-ink transition-colors", GROUND[color])}>
          <div className="flex items-center gap-3">
            {card.photo ? (
              // eslint-disable-next-line @next/next/no-img-element
              <img src={photoUrl(card.photo, "thumb")} alt="" className="bg-card size-12 shrink-0 rounded-full object-cover" />
            ) : (
              <span className="bg-card size-12 shrink-0 rounded-full" />
            )}
            <span className="min-w-0 truncate font-semibold">{card.name}</span>
          </div>
          <span className="font-wordmark self-end text-ds-headline font-bold tracking-tight">
            mesita<span className="text-ds-tint">.</span>
          </span>
        </div>
        <div className="flex min-w-0 flex-col gap-3">
          <div role="radiogroup" aria-labelledby="card-color" className="grid w-fit grid-cols-4 gap-2 sm:grid-cols-8 md:grid-cols-4">
            {CARD_COLORS.map((c) => (
              <label key={c} className={cn("grid size-11 place-items-center rounded-full", canEdit ? "cursor-pointer" : "cursor-default")} title={t(NAME[c])}>
                <input type="radio" name="card-color" value={c} checked={c === color} disabled={!canEdit} onChange={() => void pick(c)} aria-label={t(NAME[c])} className="peer sr-only" />
                <span className={cn("border-border size-9 rounded-full border peer-checked:ring-2 peer-checked:ring-ds-ink peer-checked:ring-offset-2 peer-focus-visible:ring-2 peer-focus-visible:ring-ds-ink", GROUND[c])} />
              </label>
            ))}
          </div>
          <p className="text-ds-subhead" aria-live="polite">
            {t(NAME[color])}
          </p>
        </div>
      </div>
    </Card>
  );
}
