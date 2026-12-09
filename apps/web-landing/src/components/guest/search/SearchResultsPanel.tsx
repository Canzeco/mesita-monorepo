"use client";

// THE BAR'S RESULTS (imported from the old guest web's SearchResultsPanel.tsx,
// f89818baa^; MESITA-6438). They drop under the bar and size to content under
// a cap, so the pins stay visible underneath. On the web the bar filters the
// places the map already loaded (name-filter.ts): every row is a Mesita place,
// the body selects it on the map and Open opens it. No Google rows, no
// Location rows, no Add a place bar, no sign-in prompt.
//
// EVERY TERMINAL STATE OFFERS A WAY OUT: an empty filter says so and offers
// Clear search. It names the map, never a total: the map holds what the
// operator's cap let through for this view, not every place (MESITA-6438).

import { MapPin, SearchX } from "lucide-react";

import type { Place } from "@/lib/api/places";
import { useT } from "@/i18n/useT";

import { SearchResultRow } from "./SearchResultRow";

/** At most this many rows: the panel is a lid over the map, not a list page. */
const MAX_ROWS = 10;

export function SearchResultsPanel({
  matches,
  onSelect,
  onOpen,
  onClearSearch,
}: {
  matches: readonly Place[];
  /** The row body: select the place on the map. */
  onSelect: (place: Place) => void;
  /** The row's Open. */
  onOpen: (place: Place) => void;
  onClearSearch: () => void;
}) {
  const t = useT();
  const open = t("guest.search.open");
  return (
    <div className="flex min-h-0 flex-col overflow-hidden">
      <div className="scrollbar-thin-dark min-h-0 overflow-y-auto px-3 py-1">
        {matches.length === 0 ? (
          <div className="flex flex-col items-center justify-center py-4 text-center" data-search-no-match>
            <span className="bg-muted text-muted-foreground flex h-10 w-10 items-center justify-center rounded-2xl">
              <SearchX className="h-4 w-4" aria-hidden />
            </span>
            <p className="mt-2.5 text-sm font-semibold">{t("guest.search.noMatch")}</p>
            <button
              type="button"
              onClick={onClearSearch}
              className="text-foreground border-border hover:bg-muted/60 mt-3 inline-flex h-9 items-center rounded-full border px-3.5 text-xs font-semibold transition active:scale-[0.98]"
            >
              {t("guest.search.clear")}
            </button>
          </div>
        ) : (
          <div className="divide-border divide-y">
            {matches.slice(0, MAX_ROWS).map((place) => (
              <SearchResultRow
                key={place.id}
                mark={<MapPin aria-hidden className="text-fact-closed h-5 w-5" strokeWidth={2.25} />}
                title={place.name}
                subtitle={place.address}
                rowLabel={place.address ? `${place.name}, ${place.address}` : place.name}
                onRowClick={() => onSelect(place)}
                onOpen={() => onOpen(place)}
                openLabel={open}
              />
            ))}
          </div>
        )}
      </div>
    </div>
  );
}
