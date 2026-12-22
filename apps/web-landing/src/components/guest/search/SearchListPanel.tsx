"use client";

import { ChevronRight, MapPin, Plus } from "lucide-react";
import Link from "next/link";
import { Trans } from "react-i18next";

import type { Place } from "@/lib/api/places";
import { cn } from "@/lib/utils";
import { useT } from "@/i18n/useT";
import { Skeleton } from "../home/Skeleton";
import {
  CARD,
  CARD_BODY,
  CARD_FOOT,
  CARD_ROW,
  CARD_LINES,
  PHOTO,
  SearchListRow,
  SOCIAL_BOX,
  SOCIAL_ROW,
} from "./SearchListRow";
import { SearchRowButtonsSkeleton } from "./SearchRowButtons";

// DISCOVER'S PLACES COLUMN, FROM md (MESITA-6690, the canvas's board A4):
// a 400px column (520px from lg, MESITA-7439) at the map's right, light grey. The count first, "48
// places on the map" in a white box of its own (MESITA-7403): what the view loaded, never a total (the answer is
// capped by the operator, MESITA-6431). Then the places as cards
// (SearchListRow), 16px apart; the selected pin's card is ringed; the
// column never scrolls by itself (MESITA-6801). An area with none says so in one muted line. The last
// row always asks for the place that isn't here (AddYours, MESITA-7113), as
// the phone app's results do. The phone's web keeps the carousel.

/** The count's box, 48px, one of the column's white cards (Pato, MESITA-7403). */
const COUNT_BOX =
  "bg-card font-medium text-ds-ink my-4 flex h-12 shrink-0 items-center gap-3 rounded-(--ds-radius-lg) border border-[var(--tile-line,var(--ds-separator))] px-4 text-[15px] leading-5";

/** "Your place isn't on Mesita? Add it": opens the Add page (MESITA-7174). */
function AddYours() {
  const t = useT();
  return (
    <Link
      href="/add"
      className="bg-card focus-visible:ring-primary hover:bg-ds-fill mb-4 flex shrink-0 items-center gap-3 rounded-(--ds-radius-xl) border border-[var(--tile-line,var(--ds-separator))] p-4 text-left text-[15px] leading-5 transition outline-none focus-visible:ring-2"
      data-search-add-yours
    >
      <span className="flex size-9 shrink-0 items-center justify-center rounded-full bg-[var(--btn-bg,var(--ds-tint))] text-[var(--btn-fg,var(--ds-on-tint))]">
        <Plus className="size-[18px]" strokeWidth={2.4} aria-hidden />
      </span>
      <span className="min-w-0 flex-1">
        <span className="text-ds-ink font-medium">
          {t("guest.addYours.ask")}
        </span>{" "}
        <span className="text-foreground font-bold">
          {t("guest.addYours.act")}
        </span>
      </span>
      <ChevronRight
        className="text-muted-foreground size-4 shrink-0"
        strokeWidth={2.4}
        aria-hidden
      />
    </Link>
  );
}

export function SearchListPanel({
  places,
  loading,
  failed,
  filterLabel,
  selectedId,
  onSelect,
}: {
  places: Place[];
  loading: boolean;
  failed: boolean;
  filterLabel: string | null;
  selectedId: string | null;
  onSelect: (place: Place) => void;
}) {
  const t = useT();
  const firstLoad = loading && places.length === 0;
  return (
    <div
      className="scrollbar-thin-dark relative flex min-h-0 flex-1 flex-col overflow-y-auto px-4"
      aria-busy={loading}
      data-search-list
    >
      {firstLoad ? (
        <>
          {/* The count's own box while it loads, so nothing shifts. */}
          <div aria-hidden className={COUNT_BOX}>
            <Skeleton className="h-3.5 w-40 rounded-(--ds-radius-xs)" />
          </div>
          <ul role="list" aria-hidden className="flex flex-col gap-3 pb-4">
            {[0, 1, 2, 3].map((i) => (
              <li key={i} className={cn(CARD, "shrink-0")}>
               <span className={CARD_ROW}>
                <Skeleton className={PHOTO} />
                <span className={CARD_BODY}>
                  <span className={CARD_LINES}>
                    <span className="flex h-[22px] items-center">
                      <Skeleton className="h-4 w-3/5 rounded-(--ds-radius-xs)" />
                    </span>
                    <span className="flex h-5 items-center">
                      <Skeleton className="h-3 w-1/2 rounded-(--ds-radius-xs)" />
                    </span>
                    <span className="flex h-5 items-center">
                      <Skeleton className="h-3 w-2/5 rounded-(--ds-radius-xs)" />
                    </span>
                  </span>
                  <span className={SOCIAL_ROW}>
                    {[0, 1, 2].map((n) => (
                      <Skeleton key={n} className={SOCIAL_BOX} />
                    ))}
                  </span>
                  <SearchRowButtonsSkeleton className={CARD_FOOT} />
                </span>
               </span>
              </li>
            ))}
          </ul>
        </>
      ) : places.length === 0 ? (
        failed ? null : (
          <>
            {/* NOTHING HERE: one big card that asks for the place (MESITA-7444,
                Pato 2026-12-18: "make that shit bigger"). */}
            <Link
              href="/add"
              className="focus-visible:ring-primary bg-ds-tint-soft hover:bg-ds-tint-soft my-4 flex shrink-0 flex-col items-center gap-4 rounded-(--ds-radius-xl) border border-[var(--tile-line,var(--ds-separator))] px-6 py-10 text-center transition outline-none focus-visible:ring-2"
              data-search-add-yours
            >
              <span className="bg-ds-tint text-ds-ink flex size-16 items-center justify-center rounded-full">
                <Plus className="size-8" strokeWidth={2.4} aria-hidden />
              </span>
              <span className="text-foreground text-[22px] leading-7 font-extrabold tracking-[-0.02em]">
                {filterLabel
                  ? t("guest.search.add.nothingFor", { family: filterLabel })
                  : t("guest.search.add.nothing")}
              </span>
              <span className="text-muted-foreground text-base leading-6">
                {t("guest.addYours.ask")}
              </span>
              <span className="bg-ds-tint text-ds-ink flex h-12 items-center gap-2 rounded-full px-8 text-base font-bold">
                {t("guest.addYours.act")}
                <ChevronRight
                  className="size-4"
                  strokeWidth={2.6}
                  aria-hidden
                />
              </span>
            </Link>
          </>
        )
      ) : (
        <>
          <p className={COUNT_BOX} data-search-count>
            <MapPin
              className="text-foreground size-[18px] shrink-0"
              strokeWidth={2.25}
              aria-hidden
            />
            <span>
              <Trans
                t={t}
                i18nKey="guest.search.onMap"
                count={places.length}
                values={{ count: places.length }}
                components={{ b: <b className="text-foreground font-bold" /> }}
              />
            </span>
          </p>
          <ul
            role="list"
            className={cn(
              "flex flex-col gap-3 pb-4 transition-opacity",
              loading && "opacity-55",
            )}
          >
            {places.map((place) => (
              <SearchListRow
                key={place.id}
                place={place}
                selected={place.id === selectedId}
                onSelect={onSelect}
              />
            ))}
          </ul>
          <AddYours />
        </>
      )}
    </div>
  );
}
