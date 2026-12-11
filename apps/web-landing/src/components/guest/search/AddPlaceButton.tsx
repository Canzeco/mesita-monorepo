"use client";

import { Zap } from "lucide-react";

import { openAddPlace } from "../add/open-add-place";
import { cn } from "@/lib/utils";
import { useT } from "@/i18n/useT";

// ADD A PLACE IS THE CAROUSEL'S FIRST CARD (imported from the old guest web's
// AddPlaceButton.tsx, f89818baa^; MESITA-6438; Pato, MESITA-2886): page 0, so
// it waits off-screen to the left while the rail rests on place #1. It opens
// the web's Add a place (MESITA-6500, AddPlaceDialog): the phone app's sign-in
// and checkout, on the web.
//
// ALWAYS A PLACE CARD'S SIZE (Pato, MESITA-5292): it fills its box; in an
// empty area SearchRailOverlay sizes the box with a hidden RailCardSkeleton.

export function AddPlaceButton({
  empty = false,
  filterLabel = null,
}: {
  /** No places in this area: the line says so. */
  empty?: boolean;
  /** The family the visitor filtered by, named when empty (MESITA-4685). */
  filterLabel?: string | null;
}) {
  const t = useT();
  const line =
    empty && filterLabel
      ? t("guest.search.add.nothingFor", { family: filterLabel })
      : empty
        ? t("guest.search.add.nothing")
        : t("guest.search.add.notYet");
  return (
    <button
      type="button"
      onClick={() => openAddPlace()}
      className={cn(
        "group bg-foreground text-paper shadow-elev focus-visible:ring-primary flex h-full min-h-0 w-full flex-col items-center justify-center gap-1 rounded-[12px] px-5 py-3 text-center transition outline-none focus-visible:ring-2 focus-visible:ring-offset-2",
      )}
      data-search-add-button
    >
      <span className="font-sans text-base leading-5 font-semibold tracking-tight">{t("guest.search.add.headline")}</span>
      <span className="text-paper/70 text-sm leading-5">{line}</span>
      <span
        className="bg-paper text-foreground relative mt-2 flex h-9 items-center gap-1.5 rounded-full px-5 text-sm font-semibold transition group-active:scale-[0.96]"
        data-search-add-cta
      >
        <Zap aria-hidden className="h-4 w-4 fill-current" strokeWidth={2} />
        {t("guest.search.add.button")}
      </span>
    </button>
  );
}
