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
//     @place slot draws over the Guide.
//
// A MAP FIRST (MESITA-8176, Pato: "quiero que sea un mapa. No me gustaria que
// sea como un catalogo de lugares muertos"). From md, a white panel fills the
// left from the header to the floor (MESITA-8193: the city, the search field,
// Places | Social, the list, Add a place), and the map the rest, the filter
// chips over its top. On a phone, the map fills the screen, the search field and the chips over the
// top and the list in a sheet over the foot (use-phone-sheet.ts). A tapped pin
// or row shows the place's card on the map (MapPlaceCard.tsx).

import { useCallback, useEffect, useMemo, useRef, useState } from "react";
import { useRouter } from "next/navigation";

import type { Place } from "@/lib/api/places";
import { enrichPlaceOverview } from "@/lib/adapters/enrich-overview";
import { useActiveLocation } from "@/lib/active-location";
import { MAP_USER_ZOOM } from "@/lib/map-defaults";
import { DISTRITO_TEC_POINT } from "@/lib/saved-locations";
import { cardPhoto } from "@/lib/place-placeholder";
import { MEMO_OPEN } from "@/lib/memo-open";
import { placeHref } from "@/lib/place-route";
import { notePremierAd } from "@/lib/premier-ads";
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
import { useT } from "@/i18n/useT";

import { gpsFixMovesCamera, type CameraIntent } from "./camera-intent";
import {
  catalogPlaceOnMesita,
  isLocated,
  kindMatches,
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
import { cityAt } from "@/lib/guide-cities";
import { CityMenu } from "./CityMenu";
import { FilterChips } from "./FilterChips";
import { isArea } from "./location-line";
import { MapPlaceCard } from "./MapPlaceCard";
import { SearchCities } from "./SearchCities";
import { MemoButton, MemoPanel } from "./MemoPanel";
import { PanelTabs, type PanelTab } from "./PanelTabs";
import { PanelAddPlace, SearchListPanel } from "./SearchListPanel";
import { SearchAreaFailed } from "./SearchAreaFailed";
import { SearchBar } from "./SearchBar";
import { PhoneMesitaHeader } from "../BrandHeader";
import { placeOpenFact } from "../home/place-facts";
import { useWide } from "../use-wide";
import { SearchMap } from "./SearchMap";
import { SearchResultsPanel } from "./SearchResultsPanel";
import { SocialFeed } from "./SocialFeed";
import { useCatalogLoad } from "./use-catalog-load";
import { useClearWindow } from "./use-clear-window";
import { usePhoneSheet } from "./use-phone-sheet";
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

/** What the place's card takes at the foot of a phone's map, px: the camera
 *  keeps the pin above it. */
const PHONE_CARD = 200;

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
  /** The city menu's order, cities with places first; null = the list's own. */
  cityOrder?: readonly string[] | null;
}) {
  const t = useT();
  const wide = useWide();
  const router = useRouter();
  const supabase = useMemo(() => browserSupabase(), []);
  const userLocation = useUserLocation();

  const [selectedId, setSelectedId] = useState<string | null>(null);
  const [tab, setTab] = useState<PanelTab>("places");
  // The family chips (none, or one family) ride this store and the catalog
  // call. How many is the operator's; the server ranks best first and this
  // component never recuts the catalog.
  const filters = useMapFilters();
  const family = filters.familyKeys[0] ?? null;
  const [kind, setKind] = useState<KindFilter>("all");
  // The chosen location (Distrito Tec by default, Home's) wins over the device
  // fix as the place the map opens.
  const chosen = useActiveLocation();
  // THE CITY THE MAP IS ON (MESITA-6571, MESITA-8167), until the visitor moves
  // it away, and the address that names one.
  const { city, setCity, opening, heading, hrefOf, addressCityId } =
    useGuideCity(chosen);
  // THE CITY THE PAGE NAMES: that one, else the city the middle of the map is
  // in once the visitor moved it, else none ("Cities").
  const [under, setUnder] = useState<City | null>(null);
  const named = city ?? under;
  const cityLabel = named?.name ?? t("guest.search.cities.any");
  const leaveCity = useCallback(
    (centre: Coords) => {
      setCity(null);
      setUnder(cityAt(centre));
    },
    [setCity],
  );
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
    onLeaveCity: leaveCity,
  });
  // No map to show a card on: a row and a result open their place at once.
  const [mapFailed, setMapFailed] = useState(false);
  const handleMapFailed = useCallback(() => {
    setMapFailed(true);
    onMapFailed();
  }, [onMapFailed]);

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
          .filter((p) => kindMatches(kind, placeKind(p))),
        distanceCenter,
      ),
    [places, distanceCenter, kind],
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
    wide,
  );
  // Google's half of the bar, leaning to where the map is (MESITA-7298).
  const suggest = useSuggest(query, distanceCenter);
  // A PRESS OUTSIDE PUTS THE RESULTS AWAY (MESITA-7379, Pato 2026-12-18: "if
  // i click outside results of searchbar, hide results again"): the words stay
  // in the field; focusing it or typing brings the panel back.
  const [resultsAway, setResultsAway] = useState(false);
  const resultsOpen = querying && !resultsAway;
  const panelRef = useRef<HTMLElement | null>(null);
  const mapFrameRef = useClearWindow(wide);
  // The list on a phone; the results take the whole screen instead.
  const asSheet = !wide && !resultsOpen;
  const { raised, setRaised, sheetProps } = usePhoneSheet(asSheet);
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

  // The city's own field from md (CityMenu): Google's areas for its words.
  const [cityQuery, setCityQuery] = useState("");
  const areas = useSuggest(cityQuery, distanceCenter);

  // THE CITIES SHORTCUT (MESITA-6504): the camera goes to the city and the
  // map loads it. A CITY IS NOT A POINT (Pato, 2026-12-14, MESITA-6912): the
  // camera frames the city's circle and the load sends that circle's box, so
  // the Map and City lanes rank exactly the city. A later pan is the Map's
  // usual view load.
  const jumpToCity = useCallback(
    (next: City) => {
      pickedRef.current = true;
      setCity(next);
      setSelectedId(null);
      setRaised(false);
      // The results give way to the city just picked.
      setQuery("");
      barInputRef.current?.blur();
      const at = { lat: next.lat, lng: next.lng };
      const circle = cityCircleBox(next);
      askCamera({ kind: "fit", bounds: circle });
      clearPendingReload();
      void loadAt(at, circle, boxBounds(circle));
    },
    [
      askCamera,
      barInputRef,
      clearPendingReload,
      loadAt,
      setCity,
      setQuery,
      setRaised,
    ],
  );

  const pickCity = useCityAddress(addressCityId, jumpToCity);

  // The map opens fitted to the opening city's circle.
  const openingIntent = useMemo<CameraIntent | null>(
    () =>
      opening ? { gen: 0, kind: "fit", bounds: cityCircleBox(opening) } : null,
    [opening],
  );

  // A LOCATION ROW (MESITA-7298): one anchor read, then the map frames
  // Google's extent for it (else centres on its point) and loads there, as a
  // city pick does. The bar clears and a new search session starts.
  const goToLocation = useCallback(
    async (
      row: Extract<SearchSuggestion, { kind: "location" }>,
      from: Pick<ReturnType<typeof useSuggest>, "sessionToken" | "newSession">,
    ) => {
      const token = from.sessionToken();
      from.newSession();
      const at = await resolveLocation(supabase, row.placeId, token);
      if (!at) return;
      pickedRef.current = true;
      leaveCity(at);
      setSelectedId(null);
      setRaised(false);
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
      leaveCity,
      loadAt,
      setQuery,
      setRaised,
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

  // NOTHING IS PRE-SELECTED (MESITA-6690). Selecting a place outlines its row
  // and shows its card by its pin, over a lowered sheet on a phone. The camera
  // "reveal"s it (a pan only if it is out of sight, never a zoom) or, for a
  // picked result, centres it. The list never scrolls by itself (MESITA-6801).
  const select = (place: Place, camera: "reveal" | "center" = "reveal") => {
    setSelectedId(place.id);
    setRaised(false);
    if (!isLocated(place)) return;
    const height = mapFrameRef.current?.clientHeight ?? 0;
    const foot = wide || height === 0 ? 0 : PHONE_CARD / height;
    askCamera({ kind: camera, lat: place.lat, lng: place.lng, foot });
  };

  // A PIN TAKES TWO TAPS (MESITA-8176): the first selects it and shows its
  // card, the second opens the place, which an ad's place reports.
  const handleTapPlacePin = (place: Place) => {
    if (selectedId !== place.id) return select(place);
    if (place.ad === true) notePremierAd(place.id, "tap");
    openPlace(place);
  };

  // A result row's body: the place under the sight with its card, and the bar
  // cleared so the list comes back. No reload: the place is already loaded.
  const handlePickResult = (place: Place) => {
    if (mapFailed || !isLocated(place)) return openPlace(place);
    pickedRef.current = true;
    setQuery("");
    select(place, "center");
  };

  // The card goes; a focus inside it goes to the place's row, or to the tab
  // where that row is not in sight (Social, a phone's lowered sheet).
  const closeCard = useCallback(() => {
    if (selectedId && document.activeElement?.closest("[data-map-card]")) {
      const panel = panelRef.current;
      const row = wide
        ? panel?.querySelector<HTMLElement>(
            `[data-place-id="${CSS.escape(selectedId)}"] a`,
          )
        : null;
      const tabOn = panel?.querySelector<HTMLElement>(
        "[data-panel-tabs] [aria-pressed='true']",
      );
      (row ?? tabOn)?.focus({ preventScroll: true });
    }
    setSelectedId(null);
  }, [selectedId, wide]);
  // Escape closes the card, unless something over the Guide has it first: the
  // place, a pop-up, or a field.
  const cardOpen = selectedId !== null;
  useEffect(() => {
    if (!cardOpen) return;
    const onKeyDown = (e: KeyboardEvent) => {
      if (e.key !== "Escape" || e.defaultPrevented) return;
      if ((e.target as Element | null)?.closest?.("input, textarea")) return;
      if (document.querySelector("[aria-modal='true'], [data-cities-menu]"))
        return;
      if (window.location.pathname.startsWith("/place/")) return;
      closeCard();
    };
    window.addEventListener("keydown", onKeyDown);
    return () => window.removeEventListener("keydown", onKeyDown);
  }, [cardOpen, closeCard]);
  const selectedPlace = catalog.find((p) => p.id === selectedId) ?? null;
  // A place a filter or a reload took away is no longer selected, so its card
  // never comes back by itself.
  if (selectedId !== null && !selectedPlace) setSelectedId(null);

  // An area with no places asks for one with its own big card.
  const nothingHere =
    tab === "places" &&
    !catalogLoading &&
    !fetchFailed &&
    catalog.length === 0 &&
    kind === "all" &&
    !family;

  const showAll = () => {
    setKind("all");
    clearMapFamilies();
  };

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

  // The search field: over a phone's map, in the panel's bar from md. One
  // copy, so the field keeps one ref.
  const field = (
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
      placeholder={t("guest.search.placeholder")}
      label={t("guest.search.label")}
      clearLabel={t("guest.search.clear")}
    />
  );
  const memo = MEMO_OPEN ? (
    <MemoButton
      ref={memoButton}
      open={memoOpen}
      onClick={() => setMemoOpen((v) => !v)}
    />
  ) : null;
  const filterRow = (
    <FilterChips kind={kind} family={family} onKind={setKind} onAll={showAll} />
  );

  // OVER A PHONE'S MAP: the field with the cities at its right, then the
  // filters. They filter places, so Social has none. From md nothing is over
  // the map: both are in the panel (Pato, MESITA-8194: "keep map clean").
  const phoneTop = (
    <div
      className="pointer-events-none absolute inset-x-0 top-0 z-30 md:hidden"
      data-guide-top
    >
      <div
        className="pointer-events-auto flex items-center gap-2 px-4 pt-3"
        data-search-bar-row
      >
        <div
          className={cn(
            "focus-within:ring-ds-ink flex h-[50px] min-w-0 flex-1 rounded-full pr-1 pl-[18px] focus-within:ring-2",
            asSheet ? "bg-ds-paper shadow-ds-float" : "bg-ds-fill",
          )}
        >
          {field}
        </div>
        {/* Away while the field is in use, which then has the whole row. */}
        <div
          className={cn(
            "[[data-search-bar-row]:has(input:focus)_&]:hidden",
            querying && "hidden",
          )}
        >
          <SearchCities
            city={named}
            label={cityLabel}
            hrefOf={hrefOf}
            onPick={pickCity}
          />
        </div>
        {memo}
      </div>
      <div className="flex items-center pt-1.5">
        {tab === "places" && !resultsOpen ? filterRow : null}
      </div>
    </div>
  );

  // THE PANEL'S BAR, FROM md: the field with the city at its right. Drawn
  // before the page knows it is wide, so the server sends the city links.
  const panelBar = (
    <div
      className="hidden shrink-0 items-center gap-2 px-5 pt-4 md:flex"
      data-search-bar-row={wide || undefined}
    >
      <div className="bg-ds-fill has-[input:focus]:ring-ds-ink flex h-[52px] min-w-0 flex-1 items-center rounded-full pr-1 pl-4 has-[input:focus]:ring-2">
        {wide ? field : <span className="flex-1" />}
        {/* The words need the narrow bar's whole width. */}
        <CityMenu
          label={cityLabel}
          activeId={named?.id ?? null}
          order={cityOrder}
          hrefOf={hrefOf}
          onPick={pickCity}
          query={cityQuery}
          onQuery={setCityQuery}
          areas={areas.rows.filter(isArea)}
          busy={areas.busy}
          onArea={(area) => void goToLocation(area, areas)}
          className={querying ? "max-xl:hidden" : undefined}
        />
      </div>
      {wide ? memo : null}
    </div>
  );

  return (
    <div className="relative flex min-h-0 flex-1 flex-col" data-search-grid>
      <PhoneMesitaHeader />
      {/* `--sheet-peek`: how much of a phone's lowered sheet shows. The map
          ends there, so Google's own mark stays in sight. */}
      <div className="bg-ds-fill relative min-h-0 flex-1 [--panel:344px] [--sheet-peek:236px] max-md:overflow-clip lg:[--panel:400px] xl:[--panel:480px]">
        <div
          ref={mapFrameRef}
          inert={raised}
          className="absolute inset-x-0 top-0 bottom-(--sheet-peek) isolate overflow-hidden md:bottom-0 md:left-(--panel)"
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
            card={
              selectedPlace ? (
                <MapPlaceCard place={selectedPlace} onClose={closeCard} />
              ) : null
            }
            onTapPlacePin={handleTapPlacePin}
            onTapMap={() => setSelectedId(null)}
            onFirstViewport={onFirstViewport}
            onMapFailed={handleMapFailed}
            onUserViewport={onUserViewport}
            onCameraMoveStart={clearPendingReload}
          />
        </div>
        {wide ? null : phoneTop}
        <section
          ref={panelRef}
          aria-label={t("guest.search.listLabel")}
          className={cn(
            "bg-ds-paper md:border-ds-separator absolute flex min-h-0 flex-col md:inset-y-0 md:left-0 md:z-20 md:w-(--panel) md:border-r",
            resultsOpen
              ? "max-md:inset-0 max-md:z-[25] max-md:pt-[66px]"
              : "max-md:shadow-ds-float max-md:inset-x-0 max-md:top-[124px] max-md:bottom-0 max-md:z-20 max-md:rounded-t-[26px] motion-safe:max-md:transition-transform motion-safe:max-md:duration-300",
            !resultsOpen &&
              !raised &&
              "max-md:[transform:translateY(calc(100%_-_var(--sheet-peek)))] max-md:touch-none",
          )}
          {...sheetProps}
          // A mouse drags the sheet, never a link or a photo out of it.
          onDragStart={(e) => {
            if (asSheet) e.preventDefault();
          }}
          // The Tab key may land on a row below the peek.
          onFocusCapture={(e) => {
            if (
              asSheet &&
              e.target.matches(":focus-visible") &&
              e.target.closest("[data-search-list]")
            )
              setRaised(true);
          }}
          data-search-panel
        >
          {asSheet ? (
            <button
              type="button"
              onClick={() => setRaised((v) => !v)}
              aria-expanded={raised}
              aria-label={t(`guest.search.sheet.${raised ? "map" : "list"}`)}
              className="focus-visible:ring-ds-ink flex h-11 w-full shrink-0 cursor-pointer touch-none items-center justify-center rounded-t-[26px] outline-none focus-visible:ring-2 focus-visible:ring-inset md:hidden"
              data-sheet-handle
            >
              <span
                aria-hidden
                className="bg-ds-separator h-[5px] w-10 rounded-full"
              />
            </button>
          ) : null}
          {wide || !resultsOpen ? (
            <div className="shrink-0 px-4 md:px-0">
              <PanelTabs
                value={tab}
                onChange={(next) => {
                  setTab(next);
                  setResultsAway(true);
                }}
              />
            </div>
          ) : null}
          {!resultsOpen ? <div className="h-2 shrink-0 md:hidden" /> : null}
          {panelBar}
          {/* The filters' room is kept until the page knows it is wide. */}
          {!wide ? (
            <div className="hidden h-[71px] shrink-0 md:block" />
          ) : tab === "places" && !resultsOpen ? (
            <div className="flex shrink-0">{filterRow}</div>
          ) : null}
          {fetchFailed && tab === "places" ? (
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
                onLocation={(row) => void goToLocation(row, suggest)}
                onClearSearch={() => setQuery("")}
              />
            </div>
          ) : (
            <>
              {wide && memoPanel}
              <div className={wide && memoOpen ? "hidden" : "contents"}>
                {tab === "social" ? (
                  <SocialFeed
                    // The opening city's centre until the map's own is known;
                    // with neither, it waits, unless the places failed and
                    // none is coming.
                    center={
                      cameraCenter ??
                      opening ??
                      (fetchFailed
                        ? (chosen ?? location ?? DISTRITO_TEC_POINT)
                        : null)
                    }
                    scrolls={wide || raised}
                  />
                ) : (
                  <SearchListPanel
                    places={catalog}
                    kind={kind}
                    family={family !== null}
                    onShowAll={showAll}
                    cityName={city?.name ?? null}
                    heading={heading}
                    loading={catalogLoading}
                    failed={fetchFailed}
                    selectedId={selectedId}
                    selectFirst={wide && !mapFailed}
                    scrolls={wide || raised}
                    onSelect={select}
                  />
                )}
                {nothingHere ? null : <PanelAddPlace />}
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
