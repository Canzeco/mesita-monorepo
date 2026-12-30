"use client";

// THE BAR'S RESULTS (imported from the old guest web's SearchResultsPanel.tsx,
// f89818baa^; MESITA-6438). They drop under the bar and size to content under
// a cap, so the pins stay visible underneath.
//
// EVERY PLACE, NOT ONLY THE MAP'S (MESITA-7298, Pato 2026-12-17: "include all
// places, like the searchbar in consumer app … also throw directions and
// actual google places … mention if place on mesita or not"). Two sources,
// one list:
//   1. the places the map already loaded whose names match (name-filter.ts),
//      at once, before Google answers: the body selects the pin, Open opens;
//   2. what consumer-places-suggest found (use-suggest.ts), Mesita rows the
//      first list already holds left out:
//        • a place On Mesita: the body and Open open it;
//        • a place Not on Mesita: the body and Add open Add's pre-checkout,
//          the /add page's own (CreateDialog);
//        • a Location (a city, a neighbourhood, an address): the body moves
//          the map there. No button.
//
// EVERY TERMINAL STATE OFFERS A WAY OUT: nothing found says so and offers
// Clear search; a failed Google search says so under the map's own matches.

import { Loader2, Map as MapIcon, MapPin, SearchX } from "lucide-react";

import type { Place } from "@/lib/api/places";
import type { SearchSuggestion } from "@/lib/api/search-suggest";
import { useT } from "@/i18n/useT";

import { SearchResultRow } from "./SearchResultRow";

/** At most this many rows of each source: the panel is a lid over the map. */
const MAX_ROWS = 10;

type PlaceRow = Extract<SearchSuggestion, { kind: "place" }>;
type LocationRow = Extract<SearchSuggestion, { kind: "location" }>;

/** The phone's locationTypeLabel, as an i18n key. */
function locationKey(type: string | null): string {
  switch (type) {
    case "locality":
      return "city";
    case "administrative_area_level_1":
      return "state";
    case "administrative_area_level_2":
      return "region";
    case "country":
      return "country";
    case "postal_code":
      return "postal";
    case "neighborhood":
    case "sublocality":
    case "sublocality_level_1":
      return "neighborhood";
    case "route":
    case "street_address":
    case "premise":
    case "subpremise":
      return "address";
    default:
      return "location";
  }
}

function Tag({ on, children }: { on: boolean; children: string }) {
  return (
    <span
      className={
        on
          ? "bg-ds-status-green text-ds-status-green-ink inline-flex h-5 items-center rounded-full px-2 text-[11px] font-bold"
          : "bg-muted text-muted-foreground inline-flex h-5 items-center rounded-full px-2 text-[11px] font-bold"
      }
    >
      {children}
    </span>
  );
}

export function SearchResultsPanel({
  matches,
  rows,
  busy,
  failed,
  onSelect,
  onOpen,
  onOpenMesita,
  onAdd,
  onLocation,
  onClearSearch,
}: {
  /** The loaded places whose names match. */
  matches: readonly Place[];
  /** What Google found. */
  rows: readonly SearchSuggestion[];
  /** Google is still looking. */
  busy: boolean;
  /** Google's search failed. */
  failed: boolean;
  /** A loaded place's body: select it on the map. */
  onSelect: (place: Place) => void;
  /** A loaded place's Open. */
  onOpen: (place: Place) => void;
  /** A Google row On Mesita: open it. */
  onOpenMesita: (row: PlaceRow) => void;
  /** A Google row Not on Mesita: Add's pre-checkout. */
  onAdd: (row: PlaceRow) => void;
  /** A Location: move the map there. */
  onLocation: (row: LocationRow) => void;
  onClearSearch: () => void;
}) {
  const t = useT();
  const open = t("guest.search.open");
  const add = t("guest.search.add.short");
  const onMesita = t("guest.search.onMesita");
  const notOnMesita = t("guest.search.notOnMesita");
  // A Mesita place the map's list already shows is not shown twice.
  const shownIds = new Set(matches.map((p) => p.id));
  const shownSlugs = new Set(matches.map((p) => p.slug).filter(Boolean));
  const google = rows
    .filter(
      (r) =>
        r.kind === "location" ||
        !r.mesita ||
        !(
          shownIds.has(r.mesita.id) ||
          (r.mesita.slug && shownSlugs.has(r.mesita.slug))
        ),
    )
    .slice(0, MAX_ROWS);
  const nothing = matches.length === 0 && google.length === 0;

  return (
    <div className="flex min-h-0 flex-col overflow-hidden">
      <div className="scrollbar-thin-dark min-h-0 overflow-y-auto px-3 py-1 md:px-5">
        {nothing && busy ? (
          <p
            className="text-muted-foreground flex items-center justify-center gap-2 py-4 text-[15px]/5"
            data-search-busy
          >
            <Loader2 className="h-4 w-4 animate-spin" aria-hidden />
            {t("guest.search.searching")}
          </p>
        ) : nothing ? (
          <div
            className="flex flex-col items-center justify-center py-4 text-center"
            data-search-no-match
          >
            <span className="bg-muted text-muted-foreground rounded-ds-md flex h-10 w-10 items-center justify-center">
              <SearchX className="h-4 w-4" aria-hidden />
            </span>
            <p className="mt-3 text-[15px]/5 font-semibold">
              {failed ? t("guest.search.failed") : t("guest.search.noMatch")}
            </p>
            <button
              type="button"
              onClick={onClearSearch}
              className="text-foreground border-border hover:bg-muted/60 mt-3 inline-flex h-9 items-center rounded-full border px-4 text-[12px]/4 font-semibold transition active:scale-[0.98]"
            >
              {t("guest.search.clear")}
            </button>
          </div>
        ) : (
          <div className="divide-border divide-y">
            {matches.slice(0, MAX_ROWS).map((place) => (
              <SearchResultRow
                key={place.id}
                mark={
                  <MapPin
                    aria-hidden
                    className="text-fact-closed h-5 w-5"
                    strokeWidth={2.25}
                  />
                }
                title={place.name}
                subtitle={place.address}
                tag={<Tag on>{onMesita}</Tag>}
                rowLabel={
                  place.address ? `${place.name}, ${place.address}` : place.name
                }
                onRowClick={() => onSelect(place)}
                action={{
                  kind: "open",
                  label: open,
                  spoken: `${open} ${place.name}`,
                  onClick: () => onOpen(place),
                }}
              />
            ))}
            {google.map((row) =>
              row.kind === "location" ? (
                <SearchResultRow
                  key={`l:${row.placeId}`}
                  mark={
                    <MapIcon
                      aria-hidden
                      className="text-ds-muted h-5 w-5"
                      strokeWidth={2.25}
                    />
                  }
                  title={row.mainText}
                  subtitle={[
                    t(`guest.search.location.${locationKey(row.locationType)}`),
                    row.secondaryText,
                  ]
                    .filter(Boolean)
                    .join(" · ")}
                  rowLabel={`${row.mainText}${row.secondaryText ? `, ${row.secondaryText}` : ""}`}
                  onRowClick={() => onLocation(row)}
                />
              ) : (
                <SearchResultRow
                  key={`p:${row.placeId}`}
                  mark={
                    <MapPin
                      aria-hidden
                      className="text-fact-closed h-5 w-5"
                      strokeWidth={2.25}
                    />
                  }
                  title={row.mainText}
                  subtitle={row.secondaryText}
                  tag={
                    <Tag on={row.mesita !== null}>
                      {row.mesita ? onMesita : notOnMesita}
                    </Tag>
                  }
                  rowLabel={`${row.mainText}${row.secondaryText ? `, ${row.secondaryText}` : ""}, ${row.mesita ? onMesita : notOnMesita}`}
                  onRowClick={() =>
                    row.mesita ? onOpenMesita(row) : onAdd(row)
                  }
                  action={
                    row.mesita
                      ? {
                          kind: "open",
                          label: open,
                          spoken: `${open} ${row.mainText}`,
                          onClick: () => onOpenMesita(row),
                        }
                      : {
                          kind: "add",
                          label: add,
                          spoken: `${add} ${row.mainText}`,
                          onClick: () => onAdd(row),
                        }
                  }
                />
              ),
            )}
            {busy ? (
              <p
                className="text-muted-foreground flex items-center gap-2 py-3 text-[12px]/4"
                data-search-busy
              >
                <Loader2 className="h-3.5 w-3.5 animate-spin" aria-hidden />
                {t("guest.search.searching")}
              </p>
            ) : failed ? (
              <p className="text-muted-foreground py-3 text-[12px]/4">
                {t("guest.search.failed")}
              </p>
            ) : null}
          </div>
        )}
      </div>
    </div>
  );
}
