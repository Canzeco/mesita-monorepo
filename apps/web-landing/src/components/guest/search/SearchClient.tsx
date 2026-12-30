"use client";

// DISCOVER ON THE WEB (MESITA-6438, MESITA-6683): the map, its places
// and the bar. Only what a visitor with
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
// list for the results under the bar.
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
import { cn } from "@/lib/utils";
import { clearMapFamilies, useMapFilters } from "@/lib/use-map-filters";
import {
  useOnUserFix,
  useUserLocation,
  type Coords,
} from "@/lib/use-user-location";
import { useCapabilities } from "@/lib/use-capabilities";
import { useT } from "@/i18n/useT";

import {
  gpsFixMovesCamera,
  isUnderSight,
  selectionMovesCamera,
  type CameraIntent,
  type SelectionSource,
} from "./camera-intent";
import {
  catalogPlaceOnMesita,
  kindMatches,
  pinGesture,
  placeKind,
  type KindFilter,
} from "./search-pins";
import {
  boxAtSight,
  boxBounds,
  catalogIsStale,
  withDistances,
} from "./search-utils";
import { cityCircleBox, type City } from "@/lib/cities";
import type { CitySeed } from "@/lib/guide-server";
import { CityChips } from "./CityChips";
import { KindChips } from "./KindChips";
import { SearchCities } from "./SearchCities";
import { MemoButton, MemoPanel } from "./MemoPanel";
import { SearchListPanel } from "./SearchListPanel";
import { SearchAreaFailed } from "./SearchAreaFailed";
import { SearchBar } from "./SearchBar";
import { PhoneMesitaHeader } from "../BrandHeader";
import { placeOpenFact } from "../home/place-facts";
import { useWide } from "../use-wide";
import { SearchMap } from "./SearchMap";
import { SearchResultsPanel } from "./SearchResultsPanel";
import { useCatalogLoad } from "./use-catalog-load";
import { useClearWindow } from "./use-clear-window";
import { useCityAddress, useGuideCity } from "./use-guide-city";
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
  seed = null,
  cityOrder = null,
}: {
  apiKey: string;
  /** `?q=` on load (MESITA-6628): the field opens with it, filtered as typed. */
  initialQuery?: string;
  /** The opening city's list, from the page (MESITA-8167). */
  seed?: CitySeed | null;
  /** The city line's order; null = the list's own. */
  cityOrder?: readonly string[] | null;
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
  const caps = useCapabilities();
  const [kind, setKind] = useState<KindFilter>("all");
  // The chosen location (Distrito Tec by default, Home's) wins over the device
  // fix as the place the map opens.
  const chosen = useActiveLocation();
  // THE CITY THE MAP IS ON (MESITA-6571, MESITA-8167), until the visitor moves
  // it away, and the address that names one.
  const { city, setCity, opening, heading, hrefOf, addressCityId } =
    useGuideCity(chosen);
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
    supabase,
    filters,
    kind,
    chosen,
    opening,
    seed: seed && seed.cityId === opening?.id ? seed.places : null,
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
        // The server filters by kind too; here a tap answers at once.
        places
          .filter(catalogPlaceOnMesita)
          .map(enrichPlaceOverview)
          .filter((p) => kindMatches(kind, placeKind(p, caps))),
        distanceCenter,
      ),
    [places, distanceCenter, kind, caps],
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
  // A PRESS OUTSIDE PUTS THE RESULTS AWAY (MESITA-7379, Pato 2026-12-18: "if
  // i click outside results of searchbar, hide results again"): the words stay
  // in the field; focusing it or typing brings the panel back.
  const [resultsAway, setResultsAway] = useState(false);
  const resultsOpen = querying && !resultsAway;
  const panelRef = useRef<HTMLElement | null>(null);
  useEffect(() => {
    if (!resultsOpen) return;
    const onPointerDown = (e: PointerEvent) => {
      const target = e.target as Element | null;
      if (target?.closest?.("[data-search-bar-row], [data-search-results]"))
        return;
      // Add's dialog and its portals sit outside the header: theirs too.
      if (target?.closest?.("[role='dialog']")) return;
      setResultsAway(true);
    };
    document.addEventListener("pointerdown", onPointerDown, true);
    return () =>
      document.removeEventListener("pointerdown", onPointerDown, true);
  }, [resultsOpen]);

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
      // The results give way to the city just picked.
      setQuery("");
      barInputRef.current?.blur();
      const at = { lat: next.lat, lng: next.lng };
      const circle = cityCircleBox(next);
      askCamera({ kind: "fit", bounds: circle });
      clearPendingReload();
      void loadAt(at, circle, boxBounds(circle));
    },
    [askCamera, barInputRef, clearPendingReload, loadAt, setCity, setQuery],
  );

  const pickCity = useCityAddress(addressCityId, jumpToCity);

  // The map opens fitted to the opening city's circle.
  const openingIntent = useMemo<CameraIntent | null>(
    () =>
      opening
        ? { gen: 0, kind: "fit", bounds: cityCircleBox(opening) }
        : null,
    [opening],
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
      setCity,
      setQuery,
      suggest,
      supabase,
    ],
  );

  // ADD A PLACE FROM THE BAR (MESITA-7298, Pato: "if not on mesita, the same
  // button and checkout to add it"): the /add page's own pre-checkout
  // (CreatePage's pick): the Google preview, the price, then
  // Stripe Checkout. With charging off the free add needs the app.
  const [adding, setAdding] = useState<AddSuggestion | null>(null);
  const [addPreview, setAddPreview] = useState<AddPreview | null | undefined>(
    undefined,
  );
  const { price: addPrice, ask: askPrice } = useAddPrice(
    suggest.rows.some((r) => r.kind === "place" && !r.mesita),
  );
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

  // NOTHING IS PRE-SELECTED (MESITA-6690): only a tap greys a row. From md
  // the list never scrolls by itself (MESITA-6801, Pato 2026-12-12: "dont
  // auto scroll places menu when i click"); on a phone, where the tapped
  // pin's row may be under the fold, it comes into view.
  const showRow = (id: string) => {
    if (wide) return;
    panelRef.current
      ?.querySelector(`[data-place-id="${CSS.escape(id)}"]`)
      ?.scrollIntoView({ behavior: "smooth", block: "nearest" });
  };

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

  // A pin's first tap: its row lights up. A fly counts only while its pin
  // stays selected.
  const handleSelectPlace = (place: Place) => {
    arrivedRef.current = null;
    setSelectedId(place.id);
    showRow(place.id);
    revealSelection("card", place);
  };

  // A catalog pin: select · fly · open.
  const handleTapPlacePin = (place: Place) => {
    switch (pinGesture(selectedId, place.id, pinStage(place))) {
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

  // A result row's body: the place under the sight, its row lit, the bar
  // cleared so the list comes back. No reload: the place is already loaded.
  const pickedRowRef = useRef<string | null>(null);
  const handlePickResult = (place: Place) => {
    pickedRef.current = true;
    pickedRowRef.current = place.id;
    setQuery("");
    setSelectedId(place.id);
    if (typeof place.lat === "number" && typeof place.lng === "number") {
      askCamera({ kind: "center", lat: place.lat, lng: place.lng });
    }
  };

  // The list is not there while results show, so the picked place's row comes
  // into view once it is back (a phone only, as with a pin's tap).
  useEffect(() => {
    const id = pickedRowRef.current;
    if (resultsOpen || !id) return;
    pickedRowRef.current = null;
    if (wide) return;
    panelRef.current
      ?.querySelector(`[data-place-id="${CSS.escape(id)}"]`)
      ?.scrollIntoView({ block: "nearest" });
  }, [resultsOpen, selectedId, wide]);

  // MEMO (MESITA-7170): the chat in the list's spot from md, over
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

  const mapFrameRef = useClearWindow();

  // No chip is left to clear a family, so a filter kept in sessionStorage
  // from before is dropped: the Guide shows every place.
  const filtered = filters.familyKeys.length > 0;
  useEffect(() => {
    if (filtered) clearMapFamilies();
  }, [filtered]);

  return (
    // THE GUIDE (MESITA-8156, designs/guide-products-about/). On a phone the
    // map takes the top third and the search field and the list the rest;
    // while results show, they cover the map too, clear of the keyboard. From
    // md the map fills the page and the same field and list float over its
    // left as one white panel, the city chips over its top.
    <div className="relative flex min-h-0 flex-1 flex-col" data-search-grid>
      <PhoneMesitaHeader />
      <div className="relative flex min-h-0 flex-1 flex-col">
        <div
          ref={mapFrameRef}
          className="relative h-[34dvh] min-h-[200px] shrink-0 overflow-hidden md:absolute md:inset-0 md:h-auto"
        >
          <SearchMap
            apiKey={apiKey}
            places={catalog}
            dots={mapDots}
            userLocation={userLocation}
            chosenLocation={opening ?? chosen}
            selectedId={selectedId}
            searching={catalogLoading}
            cameraIntent={cameraIntent ?? openingIntent}
            onTapPlacePin={handleTapPlacePin}
            onFirstViewport={onFirstViewport}
            onMapFailed={onMapFailed}
            onUserViewport={onUserViewport}
            onCameraMoveStart={clearPendingReload}
          />
        </div>
        <div className="absolute top-4 right-5 left-[384px] z-30 hidden md:block lg:left-[432px]">
          <CityChips
            activeId={city?.id ?? null}
            order={cityOrder}
            hrefOf={hrefOf}
            onPick={pickCity}
          />
        </div>
        <section
          ref={panelRef}
          aria-label={t("guest.search.listLabel")}
          className={cn(
            // `bottom` leaves Google's own mark and terms in sight.
            "bg-ds-paper z-20 flex min-h-0 flex-1 flex-col md:absolute md:top-6 md:left-6 md:max-h-[calc(100%-4rem)] md:w-[344px] md:rounded-[26px] md:shadow-[0_8px_40px_rgba(26,7,8,0.14)] lg:w-[392px]",
            resultsOpen && "max-md:absolute max-md:inset-0",
          )}
          data-search-panel
        >
          <div
            className="flex shrink-0 items-center gap-2 px-4 pt-3 pb-1 md:pt-4"
            data-search-bar-row
          >
            <div className="bg-ds-fill focus-within:ring-ds-ink flex h-[50px] min-w-0 flex-1 rounded-full pr-1 pl-[18px] focus-within:ring-2">
              <SearchBar
                query={query}
                inputRef={barInputRef}
                showClear={query.length > 0}
                onQueryChange={(q) => {
                  setResultsAway(false);
                  setQuery(q);
                }}
                onFocus={() => setResultsAway(false)}
                onClear={() => setQuery("")}
                placeholder={
                  wide && city
                    ? t("guest.search.placeholderIn", { city: city.name })
                    : t("guest.search.placeholder")
                }
                label={t("guest.search.label")}
                clearLabel={t("guest.search.clear")}
              />
            </div>
            {/* The cities on a phone; from md the chips on the map. Away
                while the field is in use, which then has the whole row. */}
            <div
              className={cn(
                "md:hidden [[data-search-bar-row]:has(input:focus)_&]:hidden",
                querying && "hidden",
              )}
            >
              <SearchCities
                city={city}
                label={city?.name ?? t("guest.search.cities.any")}
                hrefOf={hrefOf}
                onPick={pickCity}
              />
            </div>
            {MEMO_OPEN ? (
              <MemoButton
                ref={memoButton}
                open={memoOpen}
                onClick={() => setMemoOpen((v) => !v)}
              />
            ) : null}
          </div>
          {fetchFailed ? (
            <div className="shrink-0 px-4 py-2">
              <SearchAreaFailed onRetry={retryCatalog} />
            </div>
          ) : null}
          {resultsOpen ? (
            <div
              className="flex min-h-0 flex-1 flex-col pb-2"
              data-search-results
            >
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
                    router.push(placeHref(row.mesita.slug || row.mesita.id), {
                      scroll: false,
                    });
                  }
                }}
                onAdd={(row) => void startAdd(row)}
                onLocation={(row) => void goToLocation(row)}
                onClearSearch={() => setQuery("")}
              />
            </div>
          ) : (
            <>
              {wide && memoPanel}
              <div className={wide && memoOpen ? "hidden" : "contents"}>
                <KindChips value={kind} onChange={setKind} />
                <SearchListPanel
                  places={catalog}
                  kind={kind}
                  onShowAll={() => setKind("all")}
                  cityName={city?.name ?? null}
                  heading={heading}
                  loading={catalogLoading}
                  failed={fetchFailed}
                  selectedId={selectedId}
                  onSelect={(p) => setSelectedId(p.id)}
                />
              </div>
            </>
          )}
        </section>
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
            onClose={() => setAdding(null)}
            onOpenPlace={(href) => router.push(href, { scroll: false })}
          />
        ) : null}
      </LocalDialog>
    </div>
  );
}
