"use client";

import { ChevronLeft } from "lucide-react";

import { inertButtonProps } from "../actions";
import { PlaceDetailTitle } from "./PlaceDetailTitle";
import { usePlaceProfileT } from "../i18n";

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
export function PlaceTopBar({
  name,
  onBack,
}: {
  name: string | null;
  onBack?: () => void;
}) {
  const t = usePlaceProfileT();
  return (
    // px-1.5: 6 + (44 − 24) / 2 = 16, the back chevron's glyph box on the
    // column's edge, where the photo under it starts. The stroke itself
    // begins ~8px inside its box; that is the optical call, no px-* step
    // lands the stroke at 16.
    <header className="bg-card z-20 flex h-14 shrink-0 items-center gap-1 px-ds-xs">
      <button
        type="button"
        aria-label={t("wordBack")}
        className="text-foreground hover:bg-muted flex h-11 w-11 shrink-0 items-center justify-center rounded-ds-full transition"
        {...(onBack ? { onClick: onBack } : inertButtonProps(false))}
      >
        <ChevronLeft className="h-6 w-6" strokeWidth={2.25} />
      </button>
      <PlaceDetailTitle placeName={name} />
      {/* The chevron's width again, so the name is centred on the bar. */}
      <span className="h-11 w-11 shrink-0" aria-hidden />
    </header>
  );
}
