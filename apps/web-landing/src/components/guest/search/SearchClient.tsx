"use client";

// DISCOVER ON THE WEB (MESITA-6438, MESITA-6683): the map, its places (the
// column from md, the carousel below), and the bar. Only what a visitor with
// no account can do: browse the map, pick a city, open a place.
//
// THE BAR FINDS EVERY PLACE (MESITA-7298, Pato 2026-12-17: "include all
// places, like the searchbar in consumer app"). Typing matches the names of
// the places the last consumer-places-list load brought at once
// (name-filter.ts), and asks consumer-places-suggest, the phone's Search lane,
// past the anonymous gate (use-suggest.ts): Google's places, each On Mesita or
// Not on Mesita, and Locations. A place Mesita lacks opens Add's own
// pre-checkout (CreateDialog); a Location moves the map there.
//
// A CAPPED LIST IS NOT A COMPLETE SEARCH (MESITA-6431): the map shows what
// consumer-places-list returns for the view, under the operator's cap, and
// says nothing about totals.
//
// THERE IS NO "QUERY MODE". The map never stops being the map: the catalog
// keeps loading, the camera keeps its own rules, and typing only swaps the
// rail for the results under the bar.
//
// The rest is the old screen's, unchanged in behaviour:
//   • A visitor's move reloads when the map comes to rest, at most once every
//     reloadIdleSec counted from the last reload (MESITA-2451), and only if the
//     camera has moved at least reloadMinViewportPct of that last-reload
//     screen (MESITA-2732). Only the visitor's own moves reload.
//   • THE CAMERA NEVER TELEPORTS (MESITA-2440): it moves only on an explicit
//     ask, a CameraIntent (camera-intent.ts).
//   • ONLY MESITA PLACES ON THE MAP (MESITA-2941): a Google-only stub (`g:` id)
//     is dropped, as the phone does.
//   • Opening a place is J5's (MESITA-6437): a push to /place/<slug>, which the
//     @place slot draws as the centred modal on a desktop (MESITA-6563) and
//     full screen on a phone.
//
// FROM md, THE ROUND 4 BOARD (MESITA-6571, R4Search): a 390px list column
// (the header block, "N places on the map", plain rows) docked beside the
// map, which fills the rest; pins are dots, as on the phone; the city picker is the
// only thing on the map, at its top left.

import { useCallback, useEffect, useMemo, useRef, useState } from "react";
import { useRouter } from "next/navigation";

import type { Place } from "@/lib/api/places";
import { enrichPlaceOverview } from "@/lib/adapters/enrich-overview";
import { useActiveLocation } from "@/lib/active-location";
import { MAP_USER_ZOOM } from "@/lib/map-defaults";
import { FILTERABLE_PLACE_FAMILIES } from "@/lib/place-families";
import { CONTINENTS } from "@/lib/cities";
import { cardPhoto } from "@/lib/place-placeholder";
import { MEMO_OPEN } from "@/lib/memo-open";
import { placeHref } from "@/lib/place-route";
import { browserSupabase } from "@/lib/supabase/browser";
import {
  previewToAdd,
  type AddPreview,
  type AddSuggestion,
} from "@/lib/api/add-place";
import {
  resolveLocation,
  type SearchSuggestion,
} from "@/lib/api/search-suggest";
import { openApp } from "@/lib/anonymous";
import { codeFromLink } from "@/lib/referral-code";
import { useMapFilters } from "@/lib/use-map-filters";
import {
  useOnUserFix,
  useUserLocation,
  type Coords,
} from "@/lib/use-user-location";
import { useT } from "@/i18n/useT";

import {
  gpsFixMovesCamera,
  isUnderSight,
  selectionMovesCamera,
  type CameraIntent,
  type SelectionSource,
} from "./camera-intent";
import { SearchRailOverlay } from "./search-catalog-overlays";
import { catalogPlaceOnMesita, pinGesture } from "./search-pins";
import {
  boxAtSight,
  boxBounds,
  catalogIsStale,
  withDistances,
} from "./search-utils";
import { cityCircleBox, type City } from "@/lib/cities";
import { CityChips } from "./CityChips";
import { SearchCities } from "./SearchCities";
import { MemoButton, MemoPanel } from "./MemoPanel";
import { SearchListPanel } from "./SearchListPanel";
import { SearchAreaFailed } from "./SearchAreaFailed";
import { SearchBar } from "./SearchBar";
import { SearchHeader } from "./SearchHeader";
import { PhoneMesitaHeader } from "../BrandHeader";
import { placeOpenFact } from "../home/place-facts";
import { useWide } from "../use-wide";
import { SearchMap } from "./SearchMap";
import { SearchResultsPanel } from "./SearchResultsPanel";
import { useCatalogLoad } from "./use-catalog-load";
import { useClearWindow } from "./use-clear-window";
import { useRailPager } from "./use-rail-pager";
import { useSearchQuery } from "./use-search-query";
import { useSuggest } from "./use-suggest";
import { LocalDialog } from "../home/LocalDialog";
import { CreateDialog } from "../create/CreateDialog";
import { useAddPrice } from "../create/useAddPrice";

/** Omit over each member of a union, keeping it a union. */
type DistributiveOmit<T, K extends PropertyKey> = T extends unknown
  ? Omit<T, K>
  : never;

export function SearchClient({
  apiKey,
  initialQuery = "",
}: {
  apiKey: string;
  /** `?q=` on load (MESITA-6628): the field opens with it, filtered as typed. */
  initialQuery?: string;
}) {
  const t = useT();
  const wide = useWide();
  const router = useRouter();
  const supabase = useMemo(() => browserSupabase(), []);
  const userLocation = useUserLocation();

  const [selectedId, setSelectedId] = useState<string | null>(null);
  // The family chips (none, or one family) ride this store and the catalog
  // call. How many is the operator's; the server ranks best first and this
  // component never recuts the catalog.
  const filters = useMapFilters();
  // The chosen location (Distrito Tec by default, Home's) wins over the device
  // fix as the place the map opens.
  const chosen = useActiveLocation();
  // THE CITY THE PAGE NAMES (MESITA-6571): the bar's "Search places in …"
  // and the picker on the map. The picked city, else the active one, else
  // Monterrey (LocationPicker's default; also for Distrito Tec or a pin).
  const location = userLocation;
  // THE ONE CAMERA CHANNEL (MESITA-2440).
  const [cameraIntent, setCameraIntent] = useState<CameraIntent | null>(null);
  const cameraGen = useRef(0);
  const askCamera = useCallback(
    (intent: DistributiveOmit<CameraIntent, "gen">) => {
      cameraGen.current += 1;
      setCameraIntent({ ...intent, gen: cameraGen.current } as CameraIntent);
    },
    [],
  );
  // Has the visitor moved the map or picked a result? Then the first GPS fix
  // no longer gets to centre it.
  // The city the shortcut last sent the map to (MESITA-6504), until the
  // guest moves the map away.
  const [city, setCity] = useState<City | null>(null);
  const cityLabel =
    city?.name ?? (chosen?.kind === "city" ? chosen.name : null) ?? "Monterrey";
  // The lit city chip (MESITA-6690): the picked city, else the one the label
  // names.
  const cityChipId =
    city?.id ??
    CONTINENTS.flatMap((ct) => ct.countries.flatMap((c) => c.cities)).find(
      (c) => c.name === cityLabel,
    )?.id ??
    null;
  const userMovedRef = useRef(false);
  const pickedRef = useRef(false);
  // The location disc was tapped with no fix yet: the answering fix centres.
  const locateAskedRef = useRef(false);
  const {
    places,
    dots,
    fetchFailed,
    catalogLoading,
    cameraCenter,
    lastBoxRef,
    lastFetchedCenter,
    clearPendingReload,
    loadAt,
    onFirstViewport,
    onMapFailed,
    retryCatalog,
    onUserViewport,
  } = useCatalogLoad({
    apiKey,
    supabase,
    filters,
    chosen,
    location,
    userMovedRef,
    setCity,
  });

  // Distances follow the camera the catalog was fetched for.
  const distanceCenter = cameraCenter ?? location;
  // ONLY MESITA PLACES ON THE MAP AND THE RAIL (MESITA-2941).
  const catalog = useMemo(
    () =>
      withDistances(
        places.filter(catalogPlaceOnMesita).map(enrichPlaceOverview),
        distanceCenter,
      ),
    [places, distanceCenter],
  );
  // A dot never doubles a pin (MESITA-3980).
  const mapDots = useMemo(() => {
    if (dots.length === 0) return dots;
    const pinned = new Set(catalog.map((p) => p.id));
    return dots.filter((d) => !pinned.has(d.id));
  }, [dots, catalog]);

  const { query, setQuery, barInputRef, querying, matches } = useSearchQuery(
    initialQuery,
    catalog,
  );
  // Google's half of the bar, leaning to where the map is (MESITA-7298).
  const suggest = useSuggest(query, distanceCenter);
  // THE CHROME REACTS TO THE KEYBOARD, not to the query length; a live query
  // keeps it open after blur.
  const [barFocused, setBarFocused] = useState(false);
  // A PRESS OUTSIDE PUTS THE RESULTS AWAY (MESITA-7379, Pato 2026-12-18: "if
  // i click outside results of searchbar, hide results again"): the words stay
  // in the field; focusing it or typing brings the panel back.
  const [resultsAway, setResultsAway] = useState(false);
  const resultsOpen = querying && !resultsAway;
  const searchMode = barFocused || resultsOpen;
  const searchHeaderRef = useRef<HTMLDivElement | null>(null);
  useEffect(() => {
    if (!resultsOpen) return;
    const onPointerDown = (e: PointerEvent) => {
      const target = e.target as Element | null;
      const header = searchHeaderRef.current;
      if (
        target?.closest?.("[data-search-bar-row], [data-search-over-map]") &&
        header?.contains(target)
      ) {
        return;
      }
      // Add's dialog and its portals sit outside the header: theirs too.
      if (target?.closest?.("[role='dialog']")) return;
      setResultsAway(true);
    };
    document.addEventListener("pointerdown", onPointerDown, true);
    return () =>
      document.removeEventListener("pointerdown", onPointerDown, true);
  }, [resultsOpen]);

  // A tap picked the card, so centre it even when the pager still names it.
  const centerOnSelect = useRef(false);
  // The pin the camera last FLEW to on a second tap (MESITA-2488).
  const arrivedRef = useRef<string | null>(null);

  // A GPS FIX MOVES THE BLUE DOT, NOT THE MAP (MESITA-2440).
  const firstFixSeen = useRef(location !== null);
  useOnUserFix(
    useCallback(
      (fix: Coords) => {
        const firstFix = !firstFixSeen.current;
        firstFixSeen.current = true;
        const asked = locateAskedRef.current;
        locateAskedRef.current = false;
        if (
          !gpsFixMovesCamera({
            asked,
            firstFix,
            userMoved: userMovedRef.current,
            // A chosen pin already claimed the camera (MESITA-5008).
            picked: pickedRef.current || chosen !== null,
          })
        ) {
          return;
        }
        askCamera(
          asked
            ? { kind: "center", lat: fix.lat, lng: fix.lng }
            : {
                kind: "center",
                lat: fix.lat,
                lng: fix.lng,
                minZoom: MAP_USER_ZOOM,
              },
        );
        if (catalogIsStale(lastFetchedCenter.current, fix)) {
          clearPendingReload();
          void loadAt(fix, boxAtSight(lastBoxRef.current, fix));
        }
      },
      [
        askCamera,
        chosen,
        clearPendingReload,
        lastBoxRef,
        lastFetchedCenter,
        loadAt,
      ],
    ),
  );

  // THE CITIES SHORTCUT (MESITA-6504): the camera goes to the city and the
  // map loads it. A CITY IS NOT A POINT (Pato, 2026-12-14, MESITA-6912): the
  // camera frames the city's circle and the load sends that circle's box, so
  // the Map and City lanes rank exactly the city. A later pan is the Map's
  // usual view load.
  const jumpToCity = useCallback(
    (next: City) => {
      pickedRef.current = true;
      setCity(next);
      const at = { lat: next.lat, lng: next.lng };
      const circle = cityCircleBox(next);
      askCamera({ kind: "fit", bounds: circle });
      clearPendingReload();
      void loadAt(at, circle, boxBounds(circle));
    },
    [askCamera, clearPendingReload, loadAt],
  );

  // A LOCATION ROW (MESITA-7298): one anchor read, then the map frames
  // Google's extent for it (else centres on its point) and loads there, as a
  // city pick does. The bar clears and a new search session starts.
  const goToLocation = useCallback(
    async (row: Extract<SearchSuggestion, { kind: "location" }>) => {
      const at = await resolveLocation(
        supabase,
        row.placeId,
        suggest.sessionToken(),
      );
      suggest.newSession();
      if (!at) return;
      pickedRef.current = true;
      setCity(null);
      setQuery("");
      barInputRef.current?.blur();
      const point = { lat: at.lat, lng: at.lng };
      clearPendingReload();
      if (at.viewport) {
        const box = {
          south: at.viewport.low.lat,
          west: at.viewport.low.lng,
          north: at.viewport.high.lat,
          east: at.viewport.high.lng,
        };
        askCamera({ kind: "fit", bounds: box });
        void loadAt(point, box, boxBounds(box));
      } else {
        askCamera({
          kind: "center",
          lat: at.lat,
          lng: at.lng,
          zoom: MAP_USER_ZOOM,
        });
        void loadAt(point, boxAtSight(lastBoxRef.current, point));
      }
    },
    [
      askCamera,
      barInputRef,
      clearPendingReload,
      lastBoxRef,
      loadAt,
      setQuery,
      suggest,
      supabase,
    ],
  );

  // ADD A PLACE FROM THE BAR (MESITA-7298, Pato: "if not on mesita, the same
  // button and checkout to add it"): the /add page's own pre-checkout
  // (CreatePage's pick): the Google preview, the price, a referral code, then
  // Stripe Checkout. With charging off the free add needs the app.
  const [adding, setAdding] = useState<AddSuggestion | null>(null);
  const [addPreview, setAddPreview] = useState<AddPreview | null | undefined>(
    undefined,
  );
  const { price: addPrice, ask: askPrice } = useAddPrice(
    suggest.rows.some((r) => r.kind === "place" && !r.mesita),
  );
  const [addCode, setAddCode] = useState("");
  const addWanted = useRef("");
  const startAdd = async (
    row: Extract<SearchSuggestion, { kind: "place" }>,
  ) => {
    const place: AddSuggestion = {
      placeId: row.placeId,
      mainText: row.mainText,
      secondaryText: row.secondaryText,
      mesita: null,
    };
    suggest.newSession();
    setAddCode(codeFromLink());
    setAdding(place);
    setAddPreview(undefined);
    addWanted.current = place.placeId;
    void previewToAdd(supabase, place.placeId).then((p) => {
      if (addWanted.current === place.placeId) setAddPreview(p);
    });
    const price = await askPrice();
    if (price && !price.paid) {
      setAdding(null);
      openApp();
    }
  };

  // OPEN A PLACE THE J5 WAY (MESITA-6437): its own address, which the @place
  // slot intercepts beside the map on a desktop and full screen on a phone.
  const openPlace = useCallback(
    (place: Place) => {
      router.push(placeHref(place.slug || place.id), { scroll: false });
    },
    [router],
  );

  // A tap asks the camera to REVEAL the place: a pan only if it is off-screen
  // (or under the rail), never a zoom.
  const revealSelection = (
    source: SelectionSource,
    at: { lat?: number | null; lng?: number | null },
  ) => {
    if (!selectionMovesCamera(source)) return;
    if (typeof at.lat !== "number" || typeof at.lng !== "number") return;
    askCamera({ kind: "reveal", lat: at.lat, lng: at.lng });
  };

  // THE RAIL'S PAGER (use-rail-pager.ts): the selected card, the page the
  // carousel rests on, and its scroll.
  const { railRefs, railScrollRef, railSelectedId, handleRailScroll } =
    useRailPager({
      catalog,
      selectedId,
      setSelectedId,
      searchMode,
      centerOnSelect,
      arrivedRef,
    });
  // FROM md NOTHING IS PRE-SELECTED (MESITA-6690, as MESITA-6571): the
  // carousel's default page is a phone idea; beside the places column only a
  // tap selects, so no card is ringed until the guest picks one.
  const shownSelectedId = wide ? selectedId : railSelectedId;

  // THE PLACES COLUMN NEVER SCROLLS BY ITSELF (MESITA-6801, Pato 2026-12-12:
  // "dont auto scroll places menu when i click"): a pin or card tap only rings
  // the card.

  // A pin's last step before it opens: select it and fly there (MESITA-2488).
  const flyToPin = (id: string, at: { lat: number; lng: number }) => {
    arrivedRef.current = id;
    setSelectedId(id);
    askCamera({ kind: "center", lat: at.lat, lng: at.lng });
  };

  const pinStage = (at: { lat?: number | null; lng?: number | null }) => ({
    arrivedId: arrivedRef.current,
    atSight:
      typeof at.lat !== "number" || typeof at.lng !== "number"
        ? true
        : isUnderSight(lastBoxRef.current, { lat: at.lat, lng: at.lng }),
  });

  // Pin or result tap → highlight + scroll the rail to the matching card.
  const handleSelectPlace = (place: Place) => {
    centerOnSelect.current = true;
    setSelectedId(place.id);
    revealSelection("card", place);
  };

  // A catalog pin: select · fly · open.
  const handleTapPlacePin = (place: Place) => {
    switch (pinGesture(shownSelectedId, place.id, pinStage(place))) {
      case "select":
        handleSelectPlace(place);
        return;
      case "fly":
        if (typeof place.lat === "number" && typeof place.lng === "number") {
          flyToPin(place.id, { lat: place.lat, lng: place.lng });
        }
        return;
      case "open":
        openPlace(place);
        return;
    }
  };

  // A result row's body: the place under the sight, its card on the rail, the
  // bar cleared so the rail comes back. No reload: the place is already loaded.
  const handlePickResult = (place: Place) => {
    pickedRef.current = true;
    setQuery("");
    centerOnSelect.current = true;
    setSelectedId(place.id);
    if (typeof place.lat === "number" && typeof place.lng === "number") {
      askCamera({ kind: "center", lat: place.lat, lng: place.lng });
    }
  };

  // MEMO (MESITA-7170): the chat in the places column's spot from md, over
  // the whole screen on a phone; hidden while closed (MESITA-7217). "Here" is where the map last loaded.
  const [memoOpen, setMemoOpen] = useState(false);
  const memoButton = useRef<HTMLButtonElement | null>(null);
  // The start shows one place of the map that is open now, with its photo.
  const memoNear =
    catalog.find((p) => cardPhoto(p) && placeOpenFact(p)?.open) ?? null;
  const memoPanel = MEMO_OPEN && (
    <MemoPanel
      open={memoOpen}
      at={distanceCenter}
      near={memoNear}
      onClose={() => {
        setMemoOpen(false);
        memoButton.current?.focus({ preventScroll: true });
      }}
      onOpenPlace={(href) => router.push(href, { scroll: false })}
    />
  );

  const mapFrameRef = useClearWindow(searchMode, catalogLoading);

  return (
    // DISCOVER. Below md (MESITA-6686) the map fills the page; the bar and
    // the city button float over its top, the place carousel over its foot.
    // From md (MESITA-6690, the canvas's board A4) the map sits beside a
    // 400px places column (520px from lg, MESITA-7439), under the top bar from lg; the bar and the city chips float
    // over its top. A place opens as the modal (MESITA-6563).
    <div className="relative flex min-h-0 flex-1 flex-col" data-search-grid>
      {/* THE PHONE'S MESITA HEADER (MESITA-6847, Pato 2026-12-13: "header
          location / searchbar / map / bottom menu"): the mark and Mesita,
          the city button at its right, above the map; the search field
          floats over the map's top under it. Below lg; from md the city
          chips on the map take the button's place. */}
      <PhoneMesitaHeader>
        <div className="contents md:hidden">
          <SearchCities
            city={city}
            label={cityLabel}
            onPick={jumpToCity}
            inHeader
          />
        </div>
      </PhoneMesitaHeader>
      {/* The map, then from md its places column beside it. */}
      <div className="flex min-h-0 flex-1 flex-col md:flex-row">
        <div
          ref={mapFrameRef}
          className="relative min-h-0 flex-1 overflow-hidden md:min-w-0"
        >
          <div ref={searchHeaderRef} className="contents" data-search-left>
            <SearchHeader
              memo={
                MEMO_OPEN ? (
                  <MemoButton
                    ref={memoButton}
                    open={memoOpen}
                    onClick={() => setMemoOpen((v) => !v)}
                  />
                ) : null
              }
              chips={<CityChips activeId={cityChipId} onPick={jumpToCity} />}
              bar={
                <SearchBar
                  query={query}
                  inputRef={barInputRef}
                  showClear={query.length > 0}
                  onQueryChange={(q) => {
                    setResultsAway(false);
                    setQuery(q);
                  }}
                  onFocus={() => {
                    setResultsAway(false);
                    setBarFocused(true);
                  }}
                  onBlur={() => setBarFocused(false)}
                  onClear={() => setQuery("")}
                  placeholder={
                    wide
                      ? t("guest.search.placeholderIn", { city: cityLabel })
                      : t("guest.search.placeholder")
                  }
                  label={t("guest.search.label")}
                  clearLabel={t("guest.search.clear")}
                />
              }
            >
              {resultsOpen && (
                <div className="border-border bg-card/95 shadow-ds-card rounded-ds-md flex max-h-[55dvh] min-h-0 flex-col overflow-hidden border backdrop-blur-xl">
                  <SearchResultsPanel
                    matches={matches}
                    rows={suggest.rows}
                    busy={suggest.busy}
                    failed={suggest.failed}
                    onSelect={handlePickResult}
                    onOpen={openPlace}
                    onOpenMesita={(row) => {
                      suggest.newSession();
                      if (row.mesita) {
                        router.push(
                          placeHref(row.mesita.slug || row.mesita.id),
                          { scroll: false },
                        );
                      }
                    }}
                    onAdd={(row) => void startAdd(row)}
                    onLocation={(row) => void goToLocation(row)}
                    onClearSearch={() => setQuery("")}
                  />
                </div>
              )}

              {fetchFailed && <SearchAreaFailed onRetry={retryCatalog} />}
            </SearchHeader>
          </div>
          <SearchMap
            apiKey={apiKey}
            places={catalog}
            dots={mapDots}
            userLocation={userLocation}
            chosenLocation={chosen}
            selectedId={shownSelectedId}
            searching={catalogLoading}
            cameraIntent={cameraIntent}
            onTapPlacePin={handleTapPlacePin}
            onFirstViewport={onFirstViewport}
            onMapFailed={onMapFailed}
            onUserViewport={onUserViewport}
            onCameraMoveStart={clearPendingReload}
          />
          {/* THE CAROUSEL FLOATS OVER THE MAP (MESITA-2670); search mode hides
              it: its cards are the catalog, not the results. */}
          {!searchMode && !wide && (
            <SearchRailOverlay
              places={catalog}
              filterLabel={
                FILTERABLE_PLACE_FAMILIES.find(
                  (f) => f.key === filters.familyKeys[0],
                )?.label ?? null
              }
              catalogLoading={catalogLoading}
              failed={fetchFailed}
              selectedId={railSelectedId}
              railScrollRef={railScrollRef}
              onRailScroll={handleRailScroll}
              onOpenPlace={openPlace}
              setRailCardRef={(placeId, el) => {
                if (el) railRefs.current.set(placeId, el);
                else railRefs.current.delete(placeId);
              }}
            />
          )}
        </div>
        {wide && (
          <aside
            aria-label={t("guest.search.listLabel")}
            className="border-hairline bg-ds-paper flex min-h-0 w-[420px] shrink-0 flex-col border-l lg:w-[540px]"
            data-search-places-column
          >
            {memoPanel}
            <div className={memoOpen ? "hidden" : "contents"}>
              <SearchListPanel
                places={catalog}
                loading={catalogLoading}
                failed={fetchFailed}
                filterLabel={null}
                selectedId={shownSelectedId}
                onSelect={(p) => setSelectedId(p.id)}
              />
            </div>
          </aside>
        )}
        {!wide && memoPanel}
      </div>
      <LocalDialog
        open={adding !== null}
        onClose={() => setAdding(null)}
        ariaLabel={adding?.mainText ?? ""}
        fit
        wide
      >
        {adding ? (
          <CreateDialog
            key={adding.placeId}
            place={adding}
            preview={addPreview}
            pricing={addPrice}
            firstCode={addCode}
            onClose={() => setAdding(null)}
            onOpenPlace={(href) => router.push(href, { scroll: false })}
          />
        ) : null}
      </LocalDialog>
    </div>
  );
}
