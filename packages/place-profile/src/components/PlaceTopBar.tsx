"use client";

import { ChevronLeft, X } from "lucide-react";

import { inertButtonProps } from "../actions";
import { PlaceDetailTitle } from "./PlaceDetailTitle";
import { usePlaceProfileT } from "../i18n";
import { cn } from "../lib/cn";
import { WIDE } from "./place-detail/wide";

// THE PLACE SCREEN'S TOP BAR: a bare chevron and the name centred on the
// bar, nothing at the right (Pato, 2026-12-28, MESITA-8120: "remove the top
// right three dots always"). The place's menu opens from the More tile
// (ProfileActions). PlaceProfile (the guest web's place page and the Business
// preview) and PlaceTopBarSkeleton draw it; the phone draws its own twin
// (apps/mobile place-screen.tsx).
//
// A missing callback leaves its button visible and inert. A null name is
// the bar while the place loads: this same bar, a bone where the name goes
// (PlaceTopBarSkeleton draws it so), so the placeholder has the page's size.
//
// WIDE (MESITA-8176), from lg there is no bar: the name stands beside the
// photo and this one button is the round close at the window's top right. Its
// spoken word changes with it, by CSS, as its glyph does.
export function PlaceTopBar({
  name,
  onBack,
  wide = false,
}: {
  name: string | null;
  onBack?: () => void;
  wide?: boolean;
}) {
  const t = usePlaceProfileT();
  return (
    // px-1.5: 6 + (44 − 24) / 2 = 16, the back chevron's glyph box on the
    // column's edge, where the photo under it starts. The stroke itself
    // begins ~8px inside its box; that is the optical call, no px-* step
    // lands the stroke at 16.
    <header className={cn("bg-card z-20 flex h-14 shrink-0 items-center gap-1 px-ds-xs", wide && WIDE.contents)}>
      <button
        type="button"
        className={cn(
          "text-foreground hover:bg-muted flex h-11 w-11 shrink-0 items-center justify-center rounded-ds-full transition",
          wide && WIDE.close,
        )}
        {...(onBack ? { onClick: onBack } : inertButtonProps(false))}
      >
        <ChevronLeft className={cn("h-6 w-6", wide && WIDE.narrowOnly)} strokeWidth={2.25} aria-hidden />
        <span className={cn("sr-only", wide && WIDE.narrowOnly)}>{t("wordBack")}</span>
        {wide ? (
          <>
            <X className="hidden h-5 w-5 lg:block" strokeWidth={2.25} aria-hidden />
            <span className="hidden lg:sr-only lg:block">{t("wordClose")}</span>
          </>
        ) : null}
      </button>
      <PlaceDetailTitle
        placeName={name}
        className={wide ? WIDE.name : undefined}
        nameClassName={wide ? WIDE.nameText : undefined}
      />
      {/* The chevron's width again, so the name is centred on the bar. */}
      <span className={cn("h-11 w-11 shrink-0", wide && WIDE.narrowOnly)} aria-hidden />
    </header>
  );
}
