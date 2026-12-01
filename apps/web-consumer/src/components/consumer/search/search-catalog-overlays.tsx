import type { RefObject } from "react";
import { ChevronLeft, ChevronRight } from "lucide-react";

import { RemoveSavedDialog } from "@/components/consumer/RemoveSavedDialog";
import type { MapScore, Place } from "@/lib/api/places";
import type { Coords } from "@/lib/use-user-location";
import { useCardSaveShare } from "@/lib/use-card-save-share";
import { MAP_WAIT_CLASS } from "@/lib/map-defaults";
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
export const RAIL_PAGE_INSET_PX = 48;

/** One card page's width in px for a carousel `clientWidth` wide. */
export function railPageWidth(clientWidth: number): number {
  return clientWidth - RAIL_PAGE_INSET_PX;
}

// EVERY CARD ONE HEIGHT (Pato, 2026-11-29, MESITA-5177: "all places must
// be same size. also the add place black box"): the pages stretch to the
// row's tallest card and the card fills its page.
const RAIL_PAGE =
  "flex w-[calc(100%-48px)] shrink-0 snap-center flex-col gap-1.5 px-[3px] first:ml-[24px] last:mr-[24px] [&>*]:flex-1";

/** Cards per carousel page: the rail is ONE card tall (Pato, MESITA-2885:
 *  "the carousel must be one item tall, not two, its a horizontal
 *  carousel"; reverses MESITA-2878's pair). SearchClient's page math reads
 *  the same number. */
export const RAIL_PAGE_SIZE = 1;

/** The catalog cut into pages of RAIL_PAGE_SIZE, in order. */
export function railPages<T>(items: T[]): T[][] {
  const pages: T[][] = [];
  for (let i = 0; i < items.length; i += RAIL_PAGE_SIZE) {
    pages.push(items.slice(i, i + RAIL_PAGE_SIZE));
  }
  return pages;
}

/** Where the carousel floats: over the map's foot, 8px up (MESITA-2670). */
export const RAIL_FLOAT_CLASS =
  "pointer-events-none absolute inset-x-0 bottom-2 z-20";

/** Pages ahead of the places: the Add card is page 0 (MESITA-2886), so
 *  place page n sits at scroll page n + RAIL_LEAD_PAGES. SearchClient's
 *  scroll math reads the same number. */
export const RAIL_LEAD_PAGES = 1;

/** The rail's row: the carousel at the map's full width. Sideways: the
 *  pages (`RAIL_PAGE`) scroll left and right, one card each, the Add card
 *  first (MESITA-2886; MESITA-2885 pinned a narrow button beside it). */
const RAIL_ROW = "flex items-start pb-1";

/** The carousel: snap pages, sideways, aligned to their foot so a card with a
 *  discount stands taller and every photo and button stays on one line
 *  (MESITA-3246). */
const RAIL_SCROLLER =
  "scrollbar-hide flex min-w-0 flex-1 snap-x snap-mandatory items-stretch overflow-x-auto";

/** The first load's carousel (Pato, MESITA-2701: "the placeholders must be
 *  similar to the page you are loading, like the sizes"): the loaded row's
 *  own shape, the first page centred and
 *  the next one peeking at the right edge, each card RailCard's face (the
 *  score sits on the photo since MESITA-2877, so nothing waits above it).
 *  search/loading.tsx draws this same row, so the route's skeleton hands
 *  over to the first load without a move. */
export function CatalogRailSkeleton() {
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
/** The sight's `top`: the clear window's middle. */
export const SIGHT_MID_TOP = `calc((${SIGHT_TOP_CSS} + ${SIGHT_BOTTOM_CSS}) * 50%)`;

/** The map before its tiles paint: a solid green veil (MESITA-4803; no pulse,
 *  its see-through beat tinted the drawn map, MESITA-4814), the spinner ON THE CROSS
 *  (Pato, MESITA-2677: "the loading spin must be aligned with the cross"),
 *  at the sight, not the map's middle. SearchMap holds it until the tiles
 *  land; search/loading.tsx draws the same one (MESITA-2701). z-10: over
 *  the canvas, under the floating rail (z-20) and the header (z-30). */
export function MapVeil() {
  return (
    <div aria-hidden className="pointer-events-none absolute inset-0 z-10">
      <div className={cn("absolute inset-0", MAP_WAIT_CLASS)} />
    </div>
  );
}

export type LoadCoords = {
  cross: Coords | null;
  you: Coords | null;
  sent: Coords;
  /** The circle the server gated on, km (MESITA-2504). */
  radiusKm: number | null;
};

/** A signal or score for the readout: two decimals, "n/a" when absent. */
function fmtScore(v: number | null | undefined): string {
  return typeof v === "number" && Number.isFinite(v) ? v.toFixed(2) : "n/a";
}

/** " (0.42 km, k 2)": what Proximity read; empty from an older EF. */
function proximityInputs(
  score: Pick<MapScore, "distanceKm" | "distancePenalty">,
): string {
  const parts: string[] = [];
  if (typeof score.distanceKm === "number")
    parts.push(`${score.distanceKm.toFixed(2)} km`);
  if (typeof score.distancePenalty === "number")
    parts.push(`k ${score.distancePenalty}`);
  return parts.length > 0 ? ` (${parts.join(", ")})` : "";
}

// MESITA-2497/2498: development-stage check of the map (Pato: "display the
// coordinates at the bottom"). The cross, the blue dot and the centre sent
// to list-places, as of the last catalog load; MESITA-2504 adds the circle
// the load gated on (the weights it scored with until MESITA-2722), and the selected card's
// proximity · popularity · score, live as the selection moves. It was the
// white band's top section over the carousel (Pato, MESITA-2613: "on top of
// the carrousel, not in x but in y"); the band and the readout went when the
// carousel moved over the map (MESITA-2670), so nothing draws it now.
// SearchClient still records each load's coordinates (setLoadCoords) for
// when it comes back. Remove when Pato says the map is verified.
export function SearchDebugCoords({
  cross,
  you,
  sent,
  radiusKm,
  selected,
}: LoadCoords & { selected?: Place | null }) {
  const fmt = (c: Coords | null) =>
    c ? `${c.lat.toFixed(5)}, ${c.lng.toFixed(5)}` : "no fix";
  const score = selected?.score;
  return (
    <dl className="text-muted-foreground type-meta grid grid-cols-[auto_minmax(0,1fr)] gap-x-3 font-mono leading-snug whitespace-nowrap tabular-nums">
      <dt>Cross</dt>
      <dd className="text-foreground truncate">{fmt(cross)}</dd>
      <dt>You</dt>
      <dd className="text-foreground truncate">{fmt(you)}</dd>
      <dt>Loaded at</dt>
      <dd className="text-foreground truncate">{fmt(sent)}</dd>
      <dt>Radius</dt>
      <dd className="text-foreground truncate" data-debug-radius>
        {radiusKm == null ? "n/a" : `${radiusKm.toFixed(2)} km`}
      </dd>
      <dt>Card</dt>
      <dd className="text-foreground truncate" data-debug-selected>
        {score
          ? `prox ${fmtScore(score.proximity)} · pop ${fmtScore(score.popularity)} = ${fmtScore(score.final)}`
          : "n/a"}
      </dd>
    </dl>
  );
}

/** The two Area sources as the tag names them (MESITA-2703 keys; Google
 *  Nearby's two retired in MESITA-2872). */
const SOURCE_LABELS: ReadonlyArray<[string, string]> = [
  ["mesitaPopular", "Mesita Popularity"],
  ["mesitaClosest", "Mesita Proximity"],
];

/**
 * FOR THE MOMENT (Pato, MESITA-2705: "on top of the carousel … display the
 * sources where that [place] appears … then the two signals proximity and
 * popularity and the final score"): a small tag over each card, which of the
 * sources found the place and its score, read from the server's
 * `score` (MESITA-2703). Remove when Pato says the ranking is verified.
 *
 * THE PAID FACTOR IS A NUMBER, NOT A PILL (Pato, MESITA-2719): it reads
 * as `premier` on the numbers line, Premier's tier number or 1
 * (MESITA-2925; it was Selected's). Nothing on the card changes when the
 * score tag goes.
 */
export function RailScoreTag({ place }: { place: Pick<Place, "score"> }) {
  const score = place.score;
  if (!score) return null;
  const found = new Set(score.foundBy ?? []);
  const sources = SOURCE_LABELS.filter(([key]) => found.has(key)).map(
    ([, label]) => label,
  );
  return (
    <div
      className="bg-card/95 text-muted-foreground type-meta shadow-rest mb-1.5 rounded-xl px-3 py-1.5 font-mono leading-snug tabular-nums"
      data-rail-score-tag
    >
      <p className="text-foreground truncate font-semibold">
        {sources.length > 0 ? sources.join(" · ") : "no source"}
      </p>
      {/* Wraps rather than cuts: four numbers no longer fit one phone line. */}
      <p>
        {/* Premier reads as the third signal (MESITA-2718, MESITA-2925): the
            factor the final took, 1 for a place that is not Premier. */}
        {/* What Proximity read (Pato, MESITA-2830): the distance and the
            Distance penalty k, 1 ÷ (1 + k × km ÷ radius). */}
        proximity {fmtScore(score.proximity)}
        {proximityInputs(score)} · popularity {fmtScore(score.popularity)} ·
        premier{" "}
        {fmtScore(
          typeof score.selectedFactor === "number" ? score.selectedFactor : 1,
        )}{" "}
        · final {fmtScore(score.final)}
      </p>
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
  onAdd,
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
  /** The Add button's tap: the bar's Add mode (MESITA-2885). */
  onAdd: () => void;
  setRailCardRef: (placeId: string, el: HTMLElement | null) => void;
  /** The chosen family's name, for the empty card (MESITA-4685). */
  filterLabel?: string | null;
}) {
  const firstLoad = catalogLoading && places.length === 0;
  // Save and Share on a card, Home's own (MESITA-2668): a Google-only card
  // creates the place on the tap, then saves or shares it.
  const cards = useCardSaveShare();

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
      {/* Removing from Saved asks first (MESITA-4676). */}
      <RemoveSavedDialog
        name={cards.pendingRemove?.name ?? null}
        onConfirm={cards.confirmRemove}
        onCancel={cards.cancelRemove}
      />
      <div
        className="pointer-events-auto relative flex flex-col justify-center"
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
                  <AddPlaceButton onAdd={onAdd} empty={!failed} filterLabel={filterLabel} />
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
            return at < 0 ? null : (
              <RailStepper
                at={at + 1}
                of={railPages(places).length}
                onStep={(d) => stepRail(railScrollRef.current, at + d)}
              />
            );
          })()}
          <div className={RAIL_ROW}>
            <div
              ref={railScrollRef}
              onScroll={onRailScroll}
              className={RAIL_SCROLLER}
            >
              {/* Page 0: off-screen left while the rail rests on place #1. */}
              <div className={RAIL_PAGE}>
                <AddPlaceButton onAdd={onAdd} />
              </div>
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
                      saved={cards.isSaved(place)}
                      onSave={() => cards.toggle(place)}
                      onShare={() => cards.share(place)}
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

/** Scroll the rail so place page `to` (0-based) rests centred, as a swipe
 *  would; the rail's own scroll handler then moves the pin. */
function stepRail(scroller: HTMLDivElement | null, to: number) {
  const el = scroller?.children[to + RAIL_LEAD_PAGES] as HTMLElement | undefined;
  if (!scroller || !el) return;
  const box = scroller.getBoundingClientRect();
  const at = el.getBoundingClientRect();
  scroller.scrollBy({ left: at.left - box.left - (box.width - at.width) / 2, behavior: "smooth" });
}

/** THE ‹ x/n › BOX (MESITA-5321; its own box above the card, MESITA-5325):
 *  a small dark pill (MESITA-5329: "white is not visible") floating over the
 *  centred card, out of the rail's box so the map's circle never shrinks for
 *  it (MESITA-5352: "ignore that counter")'s top-left corner (the page's
 *  24px lead plus its 3px pad). ‹ is off on the first place, › on the last. */
function RailStepper({ at, of, onStep }: { at: number; of: number; onStep: (d: -1 | 1) => void }) {
  const arrow =
    "flex h-6 w-6 items-center justify-center rounded-full transition hover:bg-white/15 disabled:opacity-35";
  return (
    <div
      className="absolute bottom-full left-[27px] mb-1.5 flex h-7 w-fit items-center rounded-full bg-black/80 px-0.5 text-xs font-semibold text-white tabular-nums shadow-md backdrop-blur-sm"
      data-search-rail-stepper
    >
      <button type="button" className={arrow} disabled={at <= 1} onClick={() => onStep(-1)} aria-label="Previous place">
        <ChevronLeft className="h-3.5 w-3.5" strokeWidth={2.5} aria-hidden />
      </button>
      <span className="px-0.5" aria-live="polite">
        {at}/{of}
      </span>
      <button type="button" className={arrow} disabled={at >= of} onClick={() => onStep(1)} aria-label="Next place">
        <ChevronRight className="h-3.5 w-3.5" strokeWidth={2.5} aria-hidden />
      </button>
    </div>
  );
}
