"use client";

// SEARCH ON THE WEB (MESITA-6438): the map, its catalog rail, and the bar.
// Imported from the old guest web's SearchClient.tsx (f89818baa^), cut to what
// a visitor with no account can do: browse the map, pick a family, open a
// place. Every member path is gone (saved places, the Generate dialog, sign-in
// prompts, the created-places swap, reverse geocoding).
//
// THE BAR FILTERS THE LOADED PLACES (name-filter.ts). The old bar sent every
// query to Google through consumer-places-suggest, a paid call the anonymous
// gate keeps quiet; this page never calls it. Typing matches the names of the
// places the last consumer-places-list load brought, accents and case aside.
// A row's body selects the place on the map; its Open opens it.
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
// map, which fills the rest; pins are rating pills; the city picker is the
// only thing on the map, at its top left.

import {
  useCallback,
  useEffect,
  useLayoutEffect,
  useMemo,
  useRef,
  useState,
} from "react";
import { useRouter } from "next/navigation";
import { RotateCw } from "lucide-react";

import type { Place } from "@/lib/api/places";
import { enrichPlaceOverview } from "@/lib/adapters/enrich-overview";
import { useActiveLocation } from "@/lib/active-location";
import { MAP_USER_ZOOM } from "@/lib/map-defaults";
import { FILTERABLE_PLACE_FAMILIES } from "@/lib/place-families";
import { placeHref } from "@/lib/place-route";
import { DISTRITO_TEC_POINT } from "@/lib/saved-locations";
import { browserSupabase } from "@/lib/supabase/browser";
import { ERROR_BOX_CLASS } from "@/lib/ui-classes";
import { useMapFilters } from "@/lib/use-map-filters";
import {
  useLocateUser,
  useOnUserFix,
  useUserLocation,
  useUserLocationError,
  useUserLocationLocating,
  type Coords,
} from "@/lib/use-user-location";
import { cn } from "@/lib/utils";
import { useT } from "@/i18n/useT";

import {
  clampReloadIdleSec,
  clampReloadMinViewportPct,
  gpsFixMovesCamera,
  isUnderSight,
  RELOAD_IDLE_SEC_DEFAULT,
  RELOAD_MIN_VIEWPORT_PCT_DEFAULT,
  reloadMoveMeetsMin,
  reloadWaitMs,
  selectionMovesCamera,
  type CameraIntent,
  type SelectionSource,
} from "./camera-intent";
import { apiFetchNearbyCatalog, type MapDot } from "./catalog-api";
import { filterByName, MIN_QUERY } from "./name-filter";
import {
  RAIL_LEAD_PAGES,
  RAIL_PAGE_SIZE,
  railPageWidth,
  SearchRailOverlay,
} from "./search-catalog-overlays";
import { catalogPlaceOnMesita, pinGesture } from "./search-pins";
import {
  boxAtSight,
  boxAtZoom,
  catalogIsStale,
  defaultRailSelection,
  railCenterIndex,
  shouldCenterRailCard,
  sightBounds,
  viewportSight,
  withDistances,
} from "./search-utils";
import type { City } from "@/lib/cities";
import { SearchCities } from "./SearchCities";
import { SearchBar } from "./SearchBar";
import { SearchHeader } from "./SearchHeader";
import { SearchListPanel } from "./SearchListPanel";
import { useWide } from "../use-wide";
import { SearchLocateButton } from "./SearchLocateButton";
import {
  mapFingerIsDown,
  SearchMap,
  type ViewportBox,
  type ViewportMeta,
} from "./SearchMap";
import { SearchResultsPanel } from "./SearchResultsPanel";
import {
  getSightFrame,
  setSightFrame,
  writeSightFrameVars,
} from "./sight-frame";

/** A due reload under a resting finger checks again this often. */
const FINGER_RECHECK_MS = 250;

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
  const locating = useUserLocationLocating();
  const locationError = useUserLocationError();
  const locate = useLocateUser();
  const [places, setPlaces] = useState<Place[]>([]);
  // Places n+1…m of the last load (MESITA-3980): small dots, never in the rail.
  const [dots, setDots] = useState<MapDot[]>([]);
  // The last load failed: the alert says so in the visitor's language.
  const [fetchFailed, setFetchFailed] = useState(false);
  const [catalogLoading, setCatalogLoading] = useState(() => Boolean(apiKey));
  const [cameraCenter, setCameraCenter] = useState<Coords | null>(null);
  const viewportGen = useRef(0);
  const railRefs = useRef(new Map<string, HTMLElement | null>());
  const railScrollRef = useRef<HTMLDivElement | null>(null);

  const [selectedId, setSelectedId] = useState<string | null>(null);
  // SCROLLING THE LIST DOWN HIDES THE CHIPS (Pato, 2026-12-11, MESITA-6687,
  // after the phone's MESITA-6684: "when i scroll, the categories must be
  // hidden"): from md the family chips fold away while the rows go down and
  // the search field stays; a scroll back up, or the top, brings them back.
  const [chipsFolded, setChipsFolded] = useState(false);
  // 0-based position of the card nearest the rail's scroll start.
  const [railIndex, setRailIndex] = useState(0);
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
  const userMovedRef = useRef(false);
  const pickedRef = useRef(false);
  // The location disc was tapped with no fix yet: the answering fix centres.
  const locateAskedRef = useRef(false);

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

  // THE BAR: a local filter over the loaded places (name-filter.ts).
  const [query, setQuery] = useState(initialQuery);
  // `q` in the address follows the field (MESITA-6628): replaced, never
  // pushed, so Back still leaves Search; dropped when the field is cleared.
  useEffect(() => {
    const url = new URL(window.location.href);
    const q = query.trim();
    if ((url.searchParams.get("q") ?? "") === q) return;
    if (q) url.searchParams.set("q", q);
    else url.searchParams.delete("q");
    window.history.replaceState(window.history.state, "", url);
  }, [query]);
  // HOME'S HAND-OFF IS LOSSLESS (MESITA-6636): Home's wide field opens
  // Search on the first letter, so a Search that opens with `?q=` takes the
  // keyboard with the caret after the words and the typing carries on here.
  // Letters typed on Home while the page was still loading push a longer
  // `?q=` into this same Search: the field takes those words too. A bare
  // /search leaves focus alone (the phone's keyboard stays down).
  const [seenQuery, setSeenQuery] = useState(initialQuery);
  if (seenQuery !== initialQuery) {
    setSeenQuery(initialQuery);
    setQuery(initialQuery);
  }
  const barInputRef = useRef<HTMLInputElement | null>(null);
  useEffect(() => {
    const input = barInputRef.current;
    if (!initialQuery || !input) return;
    input.focus({ preventScroll: true });
    const end = input.value.length;
    input.setSelectionRange(end, end);
  }, [initialQuery]);
  const querying = query.trim().length >= MIN_QUERY;
  // A search remounts the list at its top: the chips come back with it.
  if (querying && chipsFolded) setChipsFolded(false);
  const matches = useMemo(
    () => (querying ? filterByName(catalog, query) : []),
    [querying, catalog, query],
  );
  // THE CHROME REACTS TO THE KEYBOARD, not to the query length; a live query
  // keeps it open after blur.
  const [barFocused, setBarFocused] = useState(false);
  const searchMode = barFocused || querying;

  const lastBoxRef = useRef<ViewportBox | null>(null);
  // Where the catalog was last ASKED for: set when the request leaves.
  const lastFetchedCenter = useRef<Coords | null>(null);
  const reloadIdleMsRef = useRef(RELOAD_IDLE_SEC_DEFAULT * 1000);
  const reloadMinViewportPctRef = useRef(RELOAD_MIN_VIEWPORT_PCT_DEFAULT);
  // The view the last catalog load asked for (MESITA-2732).
  const lastReloadBoxRef = useRef<ViewportBox | null>(null);
  // When the last catalog load left: the throttle counts from here (MESITA-2451).
  const lastLoadAtRef = useRef<number | null>(null);
  const pendingReload = useRef<ReturnType<typeof setTimeout> | null>(null);
  // A visitor's move whose reload has not left yet (MESITA-2510).
  const moveUnservedRef = useRef(false);
  // A tap picked the card, so centre it even when the pager still names it.
  const centerOnSelect = useRef(false);
  // The pin the camera last FLEW to on a second tap (MESITA-2488).
  const arrivedRef = useRef<string | null>(null);

  const clearPendingReload = useCallback(() => {
    if (pendingReload.current == null) return;
    clearTimeout(pendingReload.current);
    pendingReload.current = null;
  }, []);

  // The view as it is now. A ref, never state (MESITA-3040).
  const markViewport = useCallback((box: ViewportBox) => {
    lastBoxRef.current = box;
  }, []);

  // The blue dot read through a ref, so a GPS fix never changes `loadAt`.
  const locationRef = useRef(location);
  useEffect(() => {
    locationRef.current = location;
  }, [location]);

  // A load asks for the centre AND the visible map (MESITA-2499).
  const loadAt = useCallback(
    async (nextCenter: Coords, box: ViewportBox | null) => {
      lastFetchedCenter.current = nextCenter;
      lastLoadAtRef.current = Date.now();
      lastReloadBoxRef.current = box;
      moveUnservedRef.current = false;
      const gen = ++viewportGen.current;
      setCatalogLoading(true);
      setFetchFailed(false);
      try {
        const result = await apiFetchNearbyCatalog(
          supabase,
          nextCenter,
          sightBounds(box),
          filters.familyKeys,
        );
        if (gen !== viewportGen.current) return;
        reloadIdleMsRef.current =
          clampReloadIdleSec(result.reloadIdleSec) * 1000;
        reloadMinViewportPctRef.current = clampReloadMinViewportPct(
          result.reloadMinViewportPct,
        );
        setCameraCenter(nextCenter);
        setPlaces(result.places);
        setDots(result.dots);
      } catch {
        if (gen !== viewportGen.current) return;
        // This view never loaded: the next rest retries, however small the move.
        lastReloadBoxRef.current = null;
        setFetchFailed(true);
      } finally {
        if (gen === viewportGen.current) setCatalogLoading(false);
      }
    },
    [filters.familyKeys, supabase],
  );

  // RELOAD WHEN THE MAP COMES TO REST (MESITA-2451, MESITA-2732).
  const armIdleReload = useCallback(() => {
    clearPendingReload();
    const fire = () => {
      if (mapFingerIsDown()) {
        pendingReload.current = setTimeout(fire, FINGER_RECHECK_MS);
        return;
      }
      pendingReload.current = null;
      const box = lastBoxRef.current;
      if (!box) return;
      if (
        !reloadMoveMeetsMin(
          lastReloadBoxRef.current,
          box,
          reloadMinViewportPctRef.current,
        )
      )
        return;
      void loadAt(viewportSight(box), box);
    };
    pendingReload.current = setTimeout(
      fire,
      reloadWaitMs(lastLoadAtRef.current, Date.now(), reloadIdleMsRef.current),
    );
  }, [clearPendingReload, loadAt]);

  const onFirstViewport = useCallback(
    (box: ViewportBox) => {
      lastBoxRef.current = box;
      void loadAt(viewportSight(box), box);
    },
    [loadAt],
  );

  // No map, no first viewport: load the rail from the visitor's point instead.
  const onMapFailed = useCallback(() => {
    if (lastFetchedCenter.current) return;
    void loadAt(chosen ?? locationRef.current ?? DISTRITO_TEC_POINT, null);
  }, [chosen, loadAt]);

  // Try again after a failed load.
  const retryCatalog = () => {
    clearPendingReload();
    const box = lastBoxRef.current;
    const at = box ? viewportSight(box) : lastFetchedCenter.current;
    if (at) void loadAt(at, box);
  };

  const onUserViewport = useCallback(
    (box: ViewportBox, meta: ViewportMeta) => {
      markViewport(box);
      if (meta.resized) {
        // A resize is not the visitor's move (MESITA-2510).
        if (moveUnservedRef.current) armIdleReload();
        return;
      }
      if (meta.programmatic) {
        // A move the page made does not reload; rebase the origin.
        lastFetchedCenter.current = viewportSight(box);
        clearPendingReload();
        return;
      }
      userMovedRef.current = true;
      moveUnservedRef.current = true;
      setCity(null);
      armIdleReload();
    },
    [armIdleReload, clearPendingReload, markViewport],
  );

  useEffect(() => () => clearPendingReload(), [clearPendingReload]);

  // A family chip changes the Area pool (`loadAt` changes with it).
  useEffect(() => {
    if (!lastFetchedCenter.current || !lastBoxRef.current) return;
    clearPendingReload();
    void loadAt(viewportSight(lastBoxRef.current), lastBoxRef.current);
  }, [clearPendingReload, loadAt]);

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
      [askCamera, chosen, clearPendingReload, loadAt],
    ),
  );

  // The location disc (MESITA-2298): with a fix, centre on the visitor;
  // without one, ask — the answer centres (useOnUserFix above).
  const recentreOnGuest = useCallback(() => {
    if (!location) {
      locateAskedRef.current = true;
      locate();
      return;
    }
    askCamera({ kind: "center", lat: location.lat, lng: location.lng });
    if (catalogIsStale(lastFetchedCenter.current, location)) {
      clearPendingReload();
      void loadAt(location, boxAtSight(lastBoxRef.current, location));
    }
  }, [askCamera, clearPendingReload, loadAt, location, locate]);

  // THE CITIES SHORTCUT (MESITA-6504): the camera goes to the city's centre
  // and the map loads there, as the location disc does.
  const CITY_ZOOM = 11;
  const jumpToCity = useCallback(
    (next: City) => {
      pickedRef.current = true;
      setCity(next);
      const at = { lat: next.lat, lng: next.lng };
      // A WHOLE CITY IN VIEW (MESITA-6518, Pato: "when I select a city, add a
      // far bigger zoom out"): level 11, not the street level 14.
      askCamera({ kind: "center", ...at, zoom: CITY_ZOOM });
      clearPendingReload();
      // Load the view the map is about to show, not the old one's span.
      const frame = document
        .querySelector("[data-search-grid]")
        ?.getBoundingClientRect();
      const box =
        frame && frame.width > 0 && frame.height > 0
          ? boxAtSight(boxAtZoom(at, CITY_ZOOM, frame.width, frame.height), at)
          : boxAtSight(lastBoxRef.current, at);
      void loadAt(at, box);
    },
    [askCamera, clearPendingReload, loadAt],
  );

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

  // The centre page is selected before a tap or flick writes state.
  const railSelectedId = defaultRailSelection(
    catalog.map((p) => p.id),
    selectedId,
  );
  // FROM md NOTHING IS PRE-SELECTED (MESITA-6571): the rail's default page
  // is a phone idea; on a wide window only a tap selects, so no row is filled
  // and no pin is ink until the guest picks one.
  const shownSelectedId = wide ? selectedId : railSelectedId;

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

  const handleRailScroll = () => {
    const el = railScrollRef.current;
    if (!el || catalog.length === 0) return;
    const page = railPageWidth(el.clientWidth);
    if (page <= 0) return;
    // The Add card is scroll page 0 (MESITA-2886): place page n is scroll page n + 1.
    const placePages = Math.ceil(catalog.length / RAIL_PAGE_SIZE);
    const scrolled = railCenterIndex(
      el.scrollLeft,
      page,
      placePages + RAIL_LEAD_PAGES,
    );
    if (scrolled < RAIL_LEAD_PAGES) return;
    const next = scrolled - RAIL_LEAD_PAGES;
    setRailIndex(next);
    const first = next * RAIL_PAGE_SIZE;
    const onPage = catalog.slice(first, first + RAIL_PAGE_SIZE);
    if (onPage.some((p) => p.id === railSelectedId)) return;
    const id = onPage[0]?.id;
    // A SCROLL RINGS THE PIN, IT NEVER PANS (MESITA-2440).
    if (id) setSelectedId(id);
  };

  // A fly counts only while its pin stays selected.
  useEffect(() => {
    if (arrivedRef.current !== railSelectedId) arrivedRef.current = null;
  }, [railSelectedId]);

  // Centre the rail card for the selected place once the rail is on screen.
  useEffect(() => {
    if (!railSelectedId) return;
    const idx = catalog.findIndex((p) => p.id === railSelectedId);
    const pageIdx = idx < 0 ? idx : Math.floor(idx / RAIL_PAGE_SIZE);
    if (!shouldCenterRailCard(pageIdx, railIndex, centerOnSelect.current))
      return;
    centerOnSelect.current = false;
    railRefs.current.get(railSelectedId)?.scrollIntoView({
      behavior: "smooth",
      inline: "center",
      block: "nearest",
    });
  }, [railSelectedId, catalog, railIndex]);

  // THE RAIL RESTS ON THE SELECTED CARD'S PAGE before paint, on a new set or
  // the rail coming back after the bar.
  const catalogKey = catalog.map((p) => p.id).join("|");
  const railShown = !searchMode && catalog.length > 0;
  useLayoutEffect(() => {
    const el = railScrollRef.current;
    if (!el || !railShown) return;
    const idx = catalog.findIndex((p) => p.id === railSelectedId);
    const page = idx < 0 ? 0 : Math.floor(idx / RAIL_PAGE_SIZE);
    el.scrollLeft = (page + RAIL_LEAD_PAGES) * railPageWidth(el.clientWidth);
    // Only a new set or the rail's return re-rests it.
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [catalogKey, railShown]);

  // A PIN TAP SHOWS ITS ROW (MESITA-6571): from md the selected place's row
  // scrolls into the list's view.
  useEffect(() => {
    if (!wide || !shownSelectedId) return;
    const row = document.querySelector<HTMLElement>(
      `[data-search-list] [data-place-id="${CSS.escape(shownSelectedId)}"]`,
    );
    row?.scrollIntoView({ block: "nearest", behavior: "smooth" });
  }, [wide, shownSelectedId]);

  // THE CLEAR WINDOW (MESITA-3020): the map between the chip row's foot and
  // the card rail's top, measured live into CSS variables, never React state
  // (MESITA-3035).
  const mapFrameRef = useRef<HTMLDivElement | null>(null);
  const clearInsetsRef = useRef<{ top: number; bottom: number } | null>(null);
  useLayoutEffect(() => {
    const frame = mapFrameRef.current;
    if (!frame) return;
    const measure = () => {
      const box = frame.getBoundingClientRect();
      if (box.height <= 0) return;
      const last = clearInsetsRef.current;
      const root = frame.parentElement ?? frame;
      // From md the rail is hidden (the list sits beside the map).
      const wide = window.matchMedia("(min-width: 48rem)").matches;
      // From md the bar and chips sit in the left column: nothing covers
      // the map's top.
      const chips = wide
        ? null
        : root.querySelector<HTMLElement>("[data-search-chip-band]");
      const chipsBox = chips?.getBoundingClientRect();
      const top = wide
        ? 0
        : chipsBox && chipsBox.height > 0
          ? chipsBox.bottom - box.top
          : (last?.top ?? 0);
      const rail = wide
        ? null
        : frame.querySelector<HTMLElement>("[data-search-rail-cards]");
      const railBox = rail?.getBoundingClientRect();
      const bottom = wide
        ? 0
        : railBox && railBox.height > 0
          ? box.bottom - railBox.top
          : (last?.bottom ?? 0);
      clearInsetsRef.current = { top, bottom };
      // FROM md NOTHING COVERS THE MAP'S SIDES (MESITA-6571): the list is a
      // column beside it and a place opens as the centred modal.
      if (
        setSightFrame({
          top: top / box.height,
          bottom: 1 - bottom / box.height,
          left: 0,
          right: 1,
        })
      ) {
        writeSightFrameVars(frame, getSightFrame());
      }
    };
    writeSightFrameVars(frame, getSightFrame());
    measure();
    const ro = new ResizeObserver(measure);
    ro.observe(frame);
    for (const sel of ["[data-search-chip-band]", "[data-search-rail-cards]"]) {
      const el = (frame.parentElement ?? frame).querySelector(sel);
      if (el) ro.observe(el);
    }
    return () => ro.disconnect();
  }, [searchMode, catalogLoading]);

  return (
    // FROM md THE ROUND 4 BOARD (MESITA-6571, R4Search; MESITA-6504 had the
    // map as the page under floating panels): two columns. The list column,
    // 390px from lg (a tablet, md–lg, gets 280–340px so the map keeps room
    // beside the 96px side menu) with a hairline at its right, holds the
    // header block (the bar, the chips) and the places the map loaded; the map fills the rest, with
    // the city picker at its top left. A place opens as the centred modal
    // (MESITA-6563). The list column is `contents` on a phone, so the bar
    // and chips float over the map there as before.
    <div
      className="relative flex min-h-0 flex-1 flex-col md:flex-row"
      data-search-grid
    >
      <div
        className="md:border-hairline md:bg-card contents md:relative md:flex md:min-h-0 md:w-[clamp(280px,45%,340px)] md:shrink-0 md:flex-col md:overflow-hidden md:border-r lg:w-[390px]"
        data-search-left
      >
        <SearchHeader
          locate={
            <SearchLocateButton
              located={location !== null}
              locating={locating}
              error={locationError}
              onClick={recentreOnGuest}
            />
          }
          chipsHidden={querying || (wide && chipsFolded)}
          bar={
            <SearchBar
              query={query}
              inputRef={barInputRef}
              showClear={query.length > 0}
              onQueryChange={setQuery}
              onFocus={() => setBarFocused(true)}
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
          {querying && (
            <div className="border-border bg-card/95 shadow-elev flex max-h-[55dvh] min-h-0 flex-col overflow-hidden rounded-xl border backdrop-blur-xl">
              <SearchResultsPanel
                matches={matches}
                onSelect={handlePickResult}
                onOpen={openPlace}
                onClearSearch={() => setQuery("")}
              />
            </div>
          )}

          {fetchFailed && (
            <div className="flex flex-col items-center gap-2">
              <p
                role="alert"
                className={cn(
                  ERROR_BOX_CLASS,
                  "w-full rounded-xl backdrop-blur",
                )}
              >
                {t("guest.search.areaFailed")}
              </p>
              <button
                type="button"
                onClick={retryCatalog}
                className="text-foreground border-border bg-card hover:bg-muted inline-flex h-9 items-center gap-1.5 rounded-full border px-3.5 text-xs font-semibold transition active:scale-[0.98]"
              >
                <RotateCw className="h-3.5 w-3.5" aria-hidden />
                {t("guest.search.tryAgain")}
              </button>
            </div>
          )}
        </SearchHeader>
        {wide && !querying && (
          <div className="hidden min-h-0 flex-1 flex-col md:flex">
            <SearchListPanel
              places={catalog}
              loading={catalogLoading}
              failed={fetchFailed}
              filterLabel={
                FILTERABLE_PLACE_FAMILIES.find(
                  (f) => f.key === filters.familyKeys[0],
                )?.label ?? null
              }
              selectedId={shownSelectedId}
              onSelect={(p) => setSelectedId(p.id)}
              onFoldChips={setChipsFolded}
            />
          </div>
        )}
      </div>
      <div
        ref={mapFrameRef}
        className="relative min-h-0 flex-1 overflow-hidden md:min-w-0"
      >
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
          pinLook={wide ? "rating" : "disk"}
        />
        <SearchCities city={city} label={cityLabel} onPick={jumpToCity} />
        {/* THE CAROUSEL FLOATS OVER THE MAP (MESITA-2670); search mode hides
            it: its cards are the catalog, not the results. */}
        {!searchMode && (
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
    </div>
  );
}
