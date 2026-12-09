"use client";

import Link from "next/link";
import { Zap } from "lucide-react";
import { APP_PAGE } from "@/lib/anonymous";
import { useT } from "@/i18n/useT";
import { AppMark } from "./place-card";

/**
 * ADD A PLACE BETWEEN HOME'S BATCHES (Pato, 2026-11-30, MESITA-5257; the
 * phone's add-place-row): one slim black row after every batch of ranked
 * places. On the web (MESITA-6436) adding a place is the app's: the row
 * wears the small phone mark and opens the download page, /app. It spans
 * both columns when the list has two.
 */
export function HomeAddPlaceRow() {
  const t = useT();
  return (
    <li className="list-none @[720px]:col-span-2" data-home-add-place>
      <Link
        href={APP_PAGE}
        aria-label={t("home.addPlace.inApp")}
        className="group bg-foreground text-paper focus-visible:ring-primary flex aspect-[4/1] w-full items-center justify-between gap-3 rounded-[22px] pr-3 pl-5 text-left transition outline-none focus-visible:ring-2 focus-visible:ring-offset-2 @[720px]:aspect-auto @[720px]:h-24"
      >
        <span className="flex min-w-0 flex-col gap-0.5">
          <span className="truncate text-base leading-tight font-semibold">{t("home.addPlace.notYet")}</span>
          <span className="text-paper/70 line-clamp-2 text-sm leading-snug">{t("home.addPlace.aiBuilds")}</span>
        </span>
        <span className="bg-paper text-foreground flex h-10 shrink-0 items-center gap-1.5 rounded-full px-4 text-sm font-semibold transition group-active:scale-[0.96]">
          <Zap aria-hidden className="h-4 w-4 fill-current" strokeWidth={2} />
          {t("home.addPlace.button")}
          <AppMark />
        </span>
      </Link>
    </li>
  );
}
