"use client";

import { ChevronLeft, MoreHorizontal } from "lucide-react";

import { inertButtonProps } from "../actions";
import { PlaceDetailTitle } from "./PlaceDetailTitle";
import { usePlaceProfileT } from "../i18n";

// THE PLACE SCREEN'S TOP BAR, Instagram's profile bar: a bare chevron, the
// name in bold sans at its left and the three dots at the right edge. The
// dots open the host's sheet of the place's actions, Report last.
// PlaceProfile (the guest web's place page and the Business preview) and
// PlaceTopBarSkeleton draw it; the phone draws its own twin (apps/mobile
// place-screen.tsx).
//
// A missing callback leaves its button visible and inert. A null name is
// the bar while the place loads: this same bar, a bone where the name goes
// (PlaceTopBarSkeleton draws it so), so the placeholder has the page's size.
export function PlaceTopBar({
  name,
  onBack,
  onMore,
  moreHidden = false,
}: {
  name: string | null;
  onBack?: () => void;
  onMore?: () => void;
  /** No three-dot button: the host has no menu to open, so a 44px spacer
   *  keeps the name where it stands. */
  moreHidden?: boolean;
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
      {moreHidden ? (
        <span className="h-11 w-11 shrink-0" aria-hidden />
      ) : (
        <button
          type="button"
          aria-label={t("wordMoreOptions")}
          aria-haspopup="dialog"
          className="text-foreground hover:bg-muted flex h-11 w-11 shrink-0 items-center justify-center rounded-ds-full transition"
          {...(onMore ? { onClick: onMore } : inertButtonProps(false))}
        >
          <MoreHorizontal className="h-6 w-6" strokeWidth={2.25} />
        </button>
      )}
    </header>
  );
}
