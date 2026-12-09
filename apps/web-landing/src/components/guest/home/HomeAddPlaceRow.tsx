"use client";

import Link from "next/link";
import { Plus } from "lucide-react";
import { APP_PAGE } from "@/lib/anonymous";
import { useT } from "@/i18n/useT";
import { AppMark } from "./place-card";

/**
 * ADD A PLACE BETWEEN HOME'S BATCHES (Pato, 2026-11-30, MESITA-5257; the
 * phone's add-place-row): after every batch of ranked places. On the web
 * adding a place is the app's, so the row opens the download page, /app.
 * A QUIET ROW (MESITA-6480): a dashed hairline, a pink plus, the words and
 * "Add a place" in pink at the right, across every column of the grid.
 */
export function HomeAddPlaceRow() {
  const t = useT();
  return (
    <li className="col-span-full list-none" data-home-add-place>
      <Link
        href={APP_PAGE}
        aria-label={t("home.addPlace.inApp")}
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
          <AppMark />
        </span>
      </Link>
    </li>
  );
}
