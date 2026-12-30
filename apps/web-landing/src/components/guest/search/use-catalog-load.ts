"use client";

// THE CATALOG LOAD (split from SearchClient.tsx, MESITA-7024): the places
// and dots of the last consumer-places-list load, and when the map reloads
// them. A visitor's move reloads when the map comes to rest, at most once
// every reloadIdleSec counted from the last reload (MESITA-2451), and only if
// the camera has moved at least reloadMinViewportPct of that last-reload
// screen (MESITA-2732). Only the visitor's own moves reload.

import {
  useCallback,
  useEffect,
  useRef,
  useState,
  type MutableRefObject,
} from "react";

import type { Place } from "@/lib/api/places";
import { cityCircleBox, type City } from "@/lib/cities";
import type { MapFilters } from "@/lib/map-filters-engine";
import { DISTRITO_TEC_POINT } from "@/lib/saved-locations";
import type { useActiveLocation } from "@/lib/active-location";
import type { browserSupabase } from "@/lib/supabase/browser";
import { noteCapabilities } from "@/lib/use-capabilities";
import type { Coords } from "@/lib/use-user-location";

import {
  clampReloadIdleSec,
  clampReloadMinViewportPct,
  RELOAD_IDLE_SEC_DEFAULT,
  RELOAD_MIN_VIEWPORT_PCT_DEFAULT,
  reloadMoveMeetsMin,
  reloadWaitMs,
} from "./camera-intent";
import { apiFetchNearbyCatalog, type MapBounds, type MapDot } from "./catalog-api";
import type { KindFilter } from "./search-pins";
import { boxBounds, sightBounds, viewportSight } from "./search-utils";
import {
  mapFingerIsDown,
  type ViewportBox,
  type ViewportMeta,
} from "./SearchMap";


/** No map by now (it never drew, so it reported no view and no failure):
 *  the places load from the visitor's point anyway (MESITA-7451). */
const NO_MAP_WAIT_MS = 3000;

/** One array, so an empty set never redraws the map. */
const NO_DOTS: MapDot[] = [];
const NO_PLACES: Place[] = [];

const holds = (box: ViewportBox, at: Coords) =>
  at.lat >= box.south &&
  at.lat <= box.north &&
  at.lng >= box.west &&
  at.lng <= box.east;

/** A due reload under a resting finger checks again this often. */
const FINGER_RECHECK_MS = 250;

// THE OPENING CITY (MESITA-8167): the Guide opens on one, loaded once as a
// pick is, its whole circle, whether or not the map ever draws. The page may
// bring that city's list in its HTML (`seed`): it shows at once and the same
// load renews it quietly, no fading, no error, because the page's copy can be
// hours old and a place added a minute ago must be here.

export function useCatalogLoad({
  supabase,
  filters,
  kind,
  chosen,
  opening,
  seed,
  location,
  userMovedRef,
  onLeaveCity,
}: {
  supabase: ReturnType<typeof browserSupabase>;
  filters: MapFilters;
  /** The quick filter (MESITA-8161). */
  kind: KindFilter;
  chosen: ReturnType<typeof useActiveLocation>;
  /** The city the Guide opens on; null = the visitor's own stored point. */
  opening: City | null;
  /** The opening city's list from the page; null = none. */
  seed: Place[] | null;
  location: Coords | null;
  userMovedRef: MutableRefObject<boolean>;
  /** The visitor moved the map off its city, to this centre. */
  onLeaveCity: (centre: Coords) => void;
}) {
  const [places, setPlaces] = useState<Place[] | null>(null);
  // The page's own list, until the first answer. It is every family's, so a
  // family this tab still holds waits for its own.
  const pageList = filters.familyKeys.length === 0 ? seed : null;
  const seeded = places === null && pageList !== null;
  // Places n+1…m of the last load (MESITA-3980): small dots, never in the rail.
  const [dots, setDots] = useState<MapDot[]>([]);
  // The filter `dots` were loaded for: a dot does not say what it is.
  const [dotsFor, setDotsFor] = useState("all:");
  const asked = `${kind}:${filters.familyKeys.join()}`;
  // The last load failed: the alert says so in the visitor's language.
  const [fetchFailed, setFetchFailed] = useState(false);
  const [catalogLoading, setCatalogLoading] = useState(true);
  const [cameraCenter, setCameraCenter] = useState<Coords | null>(null);
  const viewportGen = useRef(0);

  const lastBoxRef = useRef<ViewportBox | null>(null);
  // Where the catalog was last ASKED for: set when the request leaves.
  const lastFetchedCenter = useRef<Coords | null>(null);
  const reloadIdleMsRef = useRef(RELOAD_IDLE_SEC_DEFAULT * 1000);
  const reloadMinViewportPctRef = useRef(RELOAD_MIN_VIEWPORT_PCT_DEFAULT);
  // The view the last catalog load asked for (MESITA-2732).
  const lastReloadBoxRef = useRef<ViewportBox | null>(null);
  // The exact bounds that load asked for (a city's circle), or null for the
  // visible map: a new filter asks about the same area (MESITA-8164).
  const lastExactRef = useRef<MapBounds | null>(null);
  // When the last catalog load left: the throttle counts from here (MESITA-2451).
  const lastLoadAtRef = useRef<number | null>(null);
  const pendingReload = useRef<ReturnType<typeof setTimeout> | null>(null);
  // A visitor's move whose reload has not left yet (MESITA-2510).
  const moveUnservedRef = useRef(false);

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
    async (
      nextCenter: Coords,
      box: ViewportBox | null,
      /** Exact bounds to send, past the clear-window trim: a city's circle
       *  (MESITA-6912). */
      exact?: MapBounds | null,
      /** Renews a list already on screen: a failure leaves it there. */
      quiet = false,
    ) => {
      lastFetchedCenter.current = nextCenter;
      lastLoadAtRef.current = Date.now();
      lastReloadBoxRef.current = box;
      lastExactRef.current = exact ?? null;
      moveUnservedRef.current = false;
      const gen = ++viewportGen.current;
      setCatalogLoading(true);
      setFetchFailed(false);
      try {
        const result = await apiFetchNearbyCatalog(
          supabase,
          nextCenter,
          exact ?? sightBounds(box),
          filters.familyKeys,
          kind,
        );
        if (gen !== viewportGen.current) return;
        reloadIdleMsRef.current =
          clampReloadIdleSec(result.reloadIdleSec) * 1000;
        reloadMinViewportPctRef.current = clampReloadMinViewportPct(
          result.reloadMinViewportPct,
        );
        // What is on (MESITA-7700), for every button on Discover.
        noteCapabilities(result.capabilities);
        setCameraCenter(nextCenter);
        setPlaces(result.places);
        setDots(result.dots);
        setDotsFor(asked);
      } catch {
        if (gen !== viewportGen.current) return;
        // This view never loaded: the next rest retries, however small the move.
        lastReloadBoxRef.current = null;
        setFetchFailed(!quiet);
      } finally {
        if (gen === viewportGen.current) setCatalogLoading(false);
      }
    },
    [asked, filters.familyKeys, kind, supabase],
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

  // One load of the opening city, a tick after the page mounts: a visitor's
  // stored point is known by then, and it cancels this.
  const openRef = useRef(() => {});
  useEffect(() => {
    openRef.current = () => {
      if (!opening || lastFetchedCenter.current) return;
      const circle = cityCircleBox(opening);
      void loadAt(
        { lat: opening.lat, lng: opening.lng },
        circle,
        boxBounds(circle),
        seeded,
      );
    };
  }, [opening, loadAt, seeded]);
  useEffect(() => {
    if (!opening) return;
    const soon = setTimeout(() => openRef.current(), 0);
    return () => clearTimeout(soon);
  }, [opening]);

  const onFirstViewport = useCallback(
    (box: ViewportBox) => {
      lastBoxRef.current = box;
      // The map came to the city already asked for: nothing more to load.
      const at = lastFetchedCenter.current;
      if (lastExactRef.current && at) {
        if (holds(box, at)) return;
        // Dragged away before it first rested.
        onLeaveCity(viewportSight(box));
      }
      void loadAt(viewportSight(box), box);
    },
    [loadAt, onLeaveCity],
  );

  // No map, no first viewport: load the rail from the visitor's point instead.
  const onMapFailed = useCallback(() => {
    if (opening || lastFetchedCenter.current) return;
    void loadAt(chosen ?? locationRef.current ?? DISTRITO_TEC_POINT, null);
  }, [chosen, loadAt, opening]);

  // NEVER LEFT ON THE PLACEHOLDERS (MESITA-7451): a map that neither reports
  // a view nor fails still gets its places, from the same point.
  const onMapFailedRef = useRef(onMapFailed);
  useEffect(() => {
    onMapFailedRef.current = onMapFailed;
  }, [onMapFailed]);
  useEffect(() => {
    const wait = setTimeout(() => onMapFailedRef.current(), NO_MAP_WAIT_MS);
    return () => clearTimeout(wait);
  }, []);

  // Try again after a failed load.
  const retryCatalog = () => {
    clearPendingReload();
    const box = lastBoxRef.current;
    // Still on the city that failed: its whole circle again.
    const exact = moveUnservedRef.current ? null : lastExactRef.current;
    const at =
      box && !exact ? viewportSight(box) : lastFetchedCenter.current;
    if (at) void loadAt(at, box, exact);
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
      onLeaveCity(viewportSight(box));
      armIdleReload();
    },
    [
      armIdleReload,
      clearPendingReload,
      markViewport,
      onLeaveCity,
      userMovedRef,
    ],
  );

  useEffect(() => () => clearPendingReload(), [clearPendingReload]);

  // The filter changes the pool (`loadAt` changes with it), with or without
  // a map to read the view from.
  useEffect(() => {
    const at = lastFetchedCenter.current;
    if (!at) return;
    clearPendingReload();
    const box = lastBoxRef.current;
    // Still on the picked city: its whole circle again, not only what shows.
    const exact = moveUnservedRef.current ? null : lastExactRef.current;
    void loadAt(box && !exact ? viewportSight(box) : at, box, exact);
  }, [clearPendingReload, loadAt]);

  return {
    places: places ?? pageList ?? NO_PLACES,
    dots: dotsFor === asked ? dots : NO_DOTS,
    fetchFailed,
    // The page's list stands as an answer, but only for the filter it is.
    catalogLoading: catalogLoading && !(seeded && kind === "all"),
    cameraCenter,
    lastBoxRef,
    lastFetchedCenter,
    clearPendingReload,
    loadAt,
    onFirstViewport,
    onMapFailed,
    retryCatalog,
    onUserViewport,
  };
}
