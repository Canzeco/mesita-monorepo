"use client";

// THE CATALOG RAIL OVER THE MAP'S FOOT (imported from the old guest web's
// search-catalog-overlays.tsx, f89818baa^; MESITA-6438). Save went with the
// visitor's account: the card's Like opens /app (SearchRailCard), so the
// remove-saved dialog and the save store are gone.

import Link from "next/link";
import type { RefObject } from "react";
import { ChevronLeft, ChevronRight } from "lucide-react";

import type { Place } from "@/lib/api/places";
import { MAP_WAIT_CLASS } from "@/lib/map-defaults";
import { useT } from "@/i18n/useT";
import { cn } from "@/lib/utils";

import { AddPlaceButton } from "./AddPlaceButton";
import { RailCard, RailCardSkeleton } from "./SearchRailCard";

/** How much narrower than the carousel one card page is. A page is the
 *  carousel less 96px (Pato, MESITA-3030: "make these boxes less wide";
 *  MESITA-3018's 64px, "its tooo wide, the other options must be kinda
 *  partially visible too"; MESITA-3008's 18px): a 6px gap between cards
 *  (px-[3px] each side), the first and last pages padded 48px, so the
 *  centred card sits 48px in and each neighbour peeks ~42px. A LITTLE WIDER
 *  (Pato, MESITA-3443: "a bit wide, just a bit"): 36px in, the card 24px
 *  wider, each neighbour peeking ~30px. AGAIN A BIT WIDER (MESITA-3515, Pato:
 *  "a bit wider, just a bit"): 24px in, each neighbour peeking ~18px. The carousel spans the map's full width, floating over its
 *  foot. The scroll math in SearchClient reads `railPageWidth`. */
const RAIL_PAGE_INSET_PX = 48;

/** One card page's width in px for a carousel `clientWidth` wide. */
export function railPageWidth(clientWidth: number): number {
  return clientWidth - RAIL_PAGE_INSET_PX;
}

// EVERY CARD ONE HEIGHT (Pato, 2026-11-29, MESITA-5177: "all places must
// be same size. also the add place black box"): the pages stretch to the
// row's tallest card and the card fills its page.
const RAIL_PAGE =
  "flex w-[calc(100%-48px)] shrink-0 snap-center flex-col gap-2 px-1 first:ml-[24px] last:mr-[24px] [&>*]:flex-1";

/** Cards per carousel page: the rail is ONE card tall (Pato, MESITA-2885:
 *  "the carousel must be one item tall, not two, its a horizontal
 *  carousel"; reverses MESITA-2878's pair). SearchClient's page math reads
 *  the same number. */
export const RAIL_PAGE_SIZE = 1;

/** The catalog cut into pages of RAIL_PAGE_SIZE, in order. */
function railPages<T>(items: T[]): T[][] {
  const pages: T[][] = [];
  for (let i = 0; i < items.length; i += RAIL_PAGE_SIZE) {
    pages.push(items.slice(i, i + RAIL_PAGE_SIZE));
  }
  return pages;
}

/** Where the carousel floats: over the map's foot, 8px up (MESITA-2670), and
 *  above the bar of a place being added (globals.css, MESITA-8142). */
const RAIL_FLOAT_CLASS =
  "pointer-events-none absolute inset-x-0 bottom-[calc(0.5rem+var(--wait-bar,0px))] z-20 md:bottom-[calc(1.25rem+var(--wait-bar,0px))]";

/** Pages ahead of the places. The Add card was page 0 (MESITA-2886) and
 *  peeked as a dark strip left of the first place; Pato hated it, so it is
 *  gone (MESITA-6485) and place page n is scroll page n. SearchClient's
 *  scroll math reads the same number. */
export const RAIL_LEAD_PAGES = 0;

/** The rail's row: the carousel at the map's full width. Sideways: the
 *  pages (`RAIL_PAGE`) scroll left and right, one card each, the Add card
 *  first (MESITA-2886; MESITA-2885 pinned a narrow button beside it). */
const RAIL_ROW = "flex items-start pb-1";

/** The carousel: snap pages, sideways, stretched to one height so every
 *  page is as tall as the tallest (MESITA-3246). */
const RAIL_SCROLLER =
  "scrollbar-hide flex min-w-0 flex-1 snap-x snap-mandatory items-stretch overflow-x-auto";

/** The first load's carousel (Pato, MESITA-2701: "the placeholders must be
 *  similar to the page you are loading, like the sizes"): the loaded row's
 *  own shape, the first page centred and
 *  the next one peeking at the right edge, each card RailCard's face (the
 *  score sits on the photo, so nothing waits above it).
 *  search/loading.tsx draws this same row, so the route's skeleton hands
 *  over to the first load without a move. */
function CatalogRailSkeleton() {
  return (
    <div className={RAIL_ROW} aria-hidden>
      <div className={cn(RAIL_SCROLLER, "overflow-hidden")}>
        {[0, 1].map((page) => (
          <div key={page} className={RAIL_PAGE}>
            {Array.from({ length: RAIL_PAGE_SIZE }, (_, i) => (
              <RailCardSkeleton key={i} />
            ))}
          </div>
        ))}
      </div>
    </div>
  );
}

/** The measured clear window's edges (sight-frame.ts), as CSS SearchClient's
 *  map frame feeds (MESITA-3035); the fallbacks are the fixed 38% sight. */
export const SIGHT_TOP_CSS = "var(--sight-top, 0)";
export const SIGHT_BOTTOM_CSS = "var(--sight-bottom, 0.76)";
/** The clear window's sides (MESITA-6504): the floating panels' edge. */
export const SIGHT_LEFT_CSS = "var(--sight-left, 0)";
export const SIGHT_RIGHT_CSS = "var(--sight-right, 1)";
/** The sight's `top`: the clear window's middle. */
export const SIGHT_MID_TOP = `calc((${SIGHT_TOP_CSS} + ${SIGHT_BOTTOM_CSS}) * 50%)`;

/** The map before its tiles paint: a solid green veil (MESITA-4803; no
 *  pulse, its see-through beat tinted the drawn map, MESITA-4814). SearchMap
 *  holds it until the tiles land; search/loading.tsx draws the same one
 *  (MESITA-2701). z-10: over the canvas, under the floating rail (z-20) and
 *  the header (z-30). */
export function MapVeil() {
  return (
    <div aria-hidden className="pointer-events-none absolute inset-0 z-10">
      <div className={cn("absolute inset-0", MAP_WAIT_CLASS)} />
    </div>
  );
}

// NO SCORE ON THE PHOTO (Pato, MESITA-3338: "remove the scores from here
// too", after Home's went in MESITA-3319): RailScoreOverlay, the translucent
// readout at the photo's foot (MESITA-2877, "put them on top of the image but
// kinda transparent"), is gone; the breakdown lives on the place screen's
// Overview, the Score box.

export function SearchRailOverlay({
  places,
  catalogLoading = false,
  failed = false,
  selectedId,
  railScrollRef,
  onRailScroll,
  onOpenPlace,
  setRailCardRef,
  filterLabel = null,
}: {
  places: Place[];
  catalogLoading?: boolean;
  /** The last load failed: an empty rail does not mean an empty area. */
  failed?: boolean;
  selectedId: string | null;
  railScrollRef: RefObject<HTMLDivElement | null>;
  onRailScroll: () => void;
  onOpenPlace: (place: Place) => void;
  setRailCardRef: (placeId: string, el: HTMLElement | null) => void;
  /** The chosen family's name, for the empty card (MESITA-4685). */
  filterLabel?: string | null;
}) {
  const firstLoad = catalogLoading && places.length === 0;

  // THE CAROUSEL FLOATS OVER THE MAP'S FOOT (Pato, MESITA-2670: "the
  // carousel must be floating over the map"); the white band under the map
  // and its readout (MESITA-2506, MESITA-2613) are gone. The empty state and
  // the first-load skeleton sit where the cards do. The rail is always shown
  // (MESITA-2508). It floats, so a load never resizes the map: a band that
  // sized to its rows read as a move and reloaded again (MESITA-2510).
  return (
    <div
      className={RAIL_FLOAT_CLASS}
      aria-busy={catalogLoading}
      aria-live={firstLoad ? "polite" : undefined}
      data-search-rail-band
    >
      {/* A PHONE'S WIDTH, CENTRED (MESITA-6438): the desktop's centre column
          is far wider than a phone, and a card stretched across it is not
          the phone's card. The page math reads this box's width. */}
      <div
        className="pointer-events-auto relative mx-auto flex w-full max-w-[30rem] flex-col justify-center"
        data-search-rail-cards
      >
        {firstLoad ? (
          <CatalogRailSkeleton />
        ) : places.length === 0 ? (
          // An empty area is the Add card alone, centred, and it says so:
          // nothing here is exactly when a guest adds one. A hidden place
          // card skeleton sizes it, so it is the carousel's Add card to the
          // pixel (MESITA-5292).
          <div className={RAIL_ROW} data-search-rail-empty>
            <div className={RAIL_SCROLLER}>
              <div className={RAIL_PAGE}>
                <div className="grid [&>*]:[grid-area:1/1]">
                  <div className="invisible">
                    <RailCardSkeleton />
                  </div>
                  <AddPlaceButton empty={!failed} filterLabel={filterLabel} />
                </div>
              </div>
            </div>
          </div>
        ) : (
          <>
            {/* ONE SMALL BOX ABOVE THE CARD (Pato, 2026-11-30, MESITA-5325:
              "put the counter on top of the place box … a different box …
              really small"): white like the map's chips, over the card's
              top-left corner, following the card the rail rests on. A dark
              pill on every photo before (MESITA-5321). */}
            {(() => {
              const at = places.findIndex((p) => p.id === selectedId);
              // One place needs no ‹ 1/1 › (Pato: "looks like shit").
              return at < 0 || places.length < 2 ? null : (
                <RailStepper
                  at={at + 1}
                  of={railPages(places).length}
                  onStep={(d) => stepRail(railScrollRef.current, at + d)}
                />
              );
            })()}
            <AddYoursPill />
            <div className={RAIL_ROW}>
              <div
                ref={railScrollRef}
                onScroll={onRailScroll}
                className={RAIL_SCROLLER}
              >
                {railPages(places).map((page) => (
                  <div
                    key={page[0].id}
                    ref={(el) => {
                      // Every card on the page scrolls to the page.
                      for (const place of page) setRailCardRef(place.id, el);
                    }}
                    className={cn(
                      RAIL_PAGE,
                      "transition-opacity duration-200",
                      // Dimmed, never locked (MESITA-2816): a tap during a
                      // reload still selects or opens. The Add card stays lit.
                      catalogLoading && "opacity-55",
                    )}
                  >
                    {page.map((place) => (
                      <RailCard
                        key={place.id}
                        place={place}
                        selected={place.id === selectedId}
                        onOpen={() => onOpenPlace(place)}
                      />
                    ))}
                  </div>
                ))}
              </div>
            </div>
          </>
        )}
      </div>
    </div>
  );
}

/** ADD A PLACE ON A PHONE (MESITA-8152): the bottom bar has no Add item, so
 *  the wide column's last row, "Don't see your place? Add it", is a white
 *  pill above the card's top-right corner, across from the counter. */
function AddYoursPill() {
  const t = useT();
  return (
    <Link
      href="/add"
      className="bg-ds-paper text-ds-ink shadow-ds-card focus-visible:ring-primary absolute right-[27px] bottom-full mb-2 flex h-7 items-center gap-1 rounded-full px-3 text-[12px]/4 whitespace-nowrap outline-none before:absolute before:-inset-y-2 before:inset-x-0 focus-visible:ring-2"
      data-search-add-pill
    >
      {t("guest.addYours.ask")}
      <span className="font-semibold">{t("guest.addYours.act")}</span>
    </Link>
  );
}

/** Scroll the rail so place page `to` (0-based) rests centred, as a swipe
 *  would; the rail's own scroll handler then moves the pin. */
function stepRail(scroller: HTMLDivElement | null, to: number) {
  const el = scroller?.children[to + RAIL_LEAD_PAGES] as
    HTMLElement | undefined;
  if (!scroller || !el) return;
  const box = scroller.getBoundingClientRect();
  const at = el.getBoundingClientRect();
  scroller.scrollBy({
    left: at.left - box.left - (box.width - at.width) / 2,
    behavior: "smooth",
  });
}

/** THE ‹ x/n › BOX (MESITA-5321; its own box above the card, MESITA-5325):
 *  a small dark pill (MESITA-5329: "white is not visible") floating over the
 *  centred card, out of the rail's box so the map's circle never shrinks for
 *  it (MESITA-5352: "ignore that counter")'s top-left corner (the page's
 *  24px lead plus its 3px pad). ‹ is off on the first place, › on the last. */
function RailStepper({
  at,
  of,
  onStep,
}: {
  at: number;
  of: number;
  onStep: (d: -1 | 1) => void;
}) {
  const t = useT();
  const arrow =
    "flex h-6 w-6 items-center justify-center rounded-full transition hover:bg-ds-paper/15 disabled:opacity-35";
  return (
    <div
      className="text-ds-on-dark shadow-ds-card absolute bottom-full left-[27px] mb-2 flex h-7 w-fit items-center rounded-full bg-black/80 px-0.5 text-[12px]/4 font-semibold tabular-nums backdrop-blur-sm"
      data-search-rail-stepper
    >
      <button
        type="button"
        className={arrow}
        disabled={at <= 1}
        onClick={() => onStep(-1)}
        aria-label={t("guest.search.previous")}
      >
        <ChevronLeft className="h-3.5 w-3.5" strokeWidth={2.5} aria-hidden />
      </button>
      <span className="px-0.5" aria-live="polite">
        {at}/{of}
      </span>
      <button
        type="button"
        className={arrow}
        disabled={at >= of}
        onClick={() => onStep(1)}
        aria-label={t("guest.search.next")}
      >
        <ChevronRight className="h-3.5 w-3.5" strokeWidth={2.5} aria-hidden />
      </button>
    </div>
  );
}
