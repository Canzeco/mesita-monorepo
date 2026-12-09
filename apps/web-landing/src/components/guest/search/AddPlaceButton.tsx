"use client";

import Link from "next/link";
import { Smartphone, Zap } from "lucide-react";

import { APP_PAGE } from "@/lib/anonymous";
import { cn } from "@/lib/utils";
import { useT } from "@/i18n/useT";

// ADD A PLACE IS THE CAROUSEL'S FIRST CARD (imported from the old guest web's
// AddPlaceButton.tsx, f89818baa^; MESITA-6438; Pato, MESITA-2886): page 0, so
// it waits off-screen to the left while the rail rests on place #1. On the web
// adding a place is the app's (MESITA-6431): the card is a link to /app and
// its button wears the phone mark. No price read: consumer-place-create
// pricing is a member call, and the app shows the price.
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
    <Link
      href={APP_PAGE}
      className={cn(
        "group bg-foreground text-paper shadow-elev focus-visible:ring-primary flex h-full min-h-0 w-full flex-col items-center justify-center gap-1 rounded-[22px] px-5 py-3 text-center transition outline-none focus-visible:ring-2 focus-visible:ring-offset-2",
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
        <Smartphone aria-hidden className="h-3 w-3 shrink-0 opacity-70" strokeWidth={2.25} />
      </span>
    </Link>
  );
}
