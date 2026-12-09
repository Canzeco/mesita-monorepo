"use client";

import { Plus } from "lucide-react";
import { useT } from "@/i18n/useT";
import { openAddPlace } from "../add/open-add-place";

/**
 * ADD A PLACE BETWEEN HOME'S BATCHES (Pato, 2026-11-30, MESITA-5257; the
 * phone's add-place-row): after every batch of ranked places. It opens the
 * web's Add a place (MESITA-6500, AddPlaceDialog).
 * A QUIET ROW (MESITA-6480): a dashed hairline, a pink plus, the words and
 * "Add a place" in pink at the right, across every column of the grid.
 */
export function HomeAddPlaceRow() {
  const t = useT();
  return (
    <li className="col-span-full list-none" data-home-add-place>
      <button
        type="button"
        onClick={() => openAddPlace()}
        className="group border-border text-foreground hover:bg-fill focus-visible:ring-primary flex w-full flex-wrap items-center gap-4 rounded-2xl border border-dashed px-5 py-4 text-left transition outline-none focus-visible:ring-2 focus-visible:ring-offset-2"
      >
        <span aria-hidden className="bg-[var(--brand-pink-50)] text-primary flex h-10 w-10 shrink-0 items-center justify-center rounded-xl">
          <Plus className="h-5 w-5" strokeWidth={2.25} />
        </span>
        <span className="flex min-w-0 flex-[1_1_14rem] flex-col gap-0.5">
          <span className="text-base leading-tight font-semibold">{t("home.addPlace.notYet")}</span>
          <span className="text-muted-foreground text-sm leading-snug">{t("home.addPlace.aiBuilds")}</span>
        </span>
        <span className="text-primary ml-auto flex shrink-0 items-center gap-1.5 text-sm font-semibold">
          {t("home.addPlace.button")}
        </span>
      </button>
    </li>
  );
}
