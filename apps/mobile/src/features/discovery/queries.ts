import { keepPreviousData, useInfiniteQuery, useMutation, useQuery, useQueryClient } from "@tanstack/react-query";
import { useEffect, useEffectEvent, useState } from "react";
import { Alert, AppState } from "react-native";

import { useGate, useSession } from "@/features/auth";
import { EdgeError } from "@/lib/edge";
import i18n from "@/lib/i18n/config";
import { takeSignIntent } from "@/lib/sign-gate";

import {
  fillCatalog,
  getShareCode,
  listPlaces,
  listSaved,
  rankCatalog,
  listSavedPins,
  pinToDrop,
  recordShare,
  removePin,
  resolveLocation,
  reverseGeocodeHere,
  reverseGeocodePin,
  savePin,
  setSaved,
  suggestLocations,
  suggestPlaces,
  type CatalogRank,
  type MapBounds,
  type SavedPin,
  type SavedPlaces,
} from "./api";
import { familiesOf, questionKey, type ChipKey, type Question } from "./families";
import { useActiveLocation } from "./location-context";
import { dropAll, entryFor, isStale, noteShown } from "./reload";
import { pageIds, uniquePlaces, type ActiveLocation, type CatalogPlace, type Point } from "./model";

export const discoveryKeys = {
  all: ["discovery"] as const,
  /** One list per question: lens and family (MESITA-5176). */
  catalog: (point: Point | null, question: Question) =>
    ["discovery", "catalog", point?.lat ?? null, point?.lng ?? null, questionKey(question)] as const,
  map: (point: Point | null, chip: ChipKey, n = 0) =>
    ["discovery", "map", point?.lat ?? null, point?.lng ?? null, chip, n] as const,
  saved: (guestId: string | null) => ["discovery", "saved", guestId] as const,
  locations: (input: string) => ["discovery", "locations", input] as const,
  savedPins: ["saved-pins"] as const,
  /** The pin picker's reverse geocode, at the server's ~11 m pin snap. */
  pinName: (point: Point | null) => ["discovery", "pin-name", point?.lat.toFixed(4) ?? null, point?.lng.toFixed(4) ?? null] as const,
};

type Page = { rank: CatalogRank; places: CatalogPlace[] };
type PageParam = { page: number; rank: CatalogRank | null };

const FIRST: PageParam = { page: 0, rank: null };
/** The pull spinner shows at least this long, so a fast answer still reads. */
const PULL_MIN_MS = 400;

/** `on` is false on Saved and Social, which ask no rank. */
export function useCatalog(location: ActiveLocation | null, question: Question, on: boolean) {
  const chip = questionKey(question);
  const client = useQueryClient();
  const key = discoveryKeys.catalog(location, question);
  const enabled = location !== null && on;
  const [reloading, setReloading] = useState(false);
  const [reloadFailed, setReloadFailed] = useState(false);
  const [generation, setGeneration] = useState(0);
  const query = useInfiniteQuery({
    queryKey: key,
    enabled,
    initialPageParam: FIRST,
    queryFn: async ({ pageParam, signal }): Promise<Page> => {
      const point = location as Point;
      if (!pageParam.rank) {
        // One seed and seen list per chip per reload (MESITA-5170): a
        // remount or a reconnect re-reads the same order.
        const entry = await entryFor(chip, point);
        const rank = await rankCatalog(point, question, entry, signal);
        noteShown(entry, rank.order);
        return { rank, places: rank.places };
      }
      const { rank, page } = pageParam;
      const fill = pageIds(rank.order, rank.weaves, rank.places.length, page);
      return { rank, places: await fillCatalog(point, question, rank, fill, signal) };
    },
    getNextPageParam: (last, _pages, { page }): PageParam | undefined =>
      pageIds(last.rank.order, last.rank.weaves, last.rank.places.length, page + 1).length > 0
        ? { page: page + 1, rank: last.rank }
        : undefined,
  });
  /** A reload (pull-to-refresh, or back after 30 minutes): every chip gets
   *  a new seed and seen list; the current list stays on screen until the
   *  new first page arrives, then swaps in one write. A failure keeps the
   *  old list. Never `refetch()` (TanStack v5 re-fetches every loaded page)
   *  nor `resetQueries` (it flashes the skeleton). */
  const reload = async () => {
    if (!enabled || location === null) return;
    const point = location as Point;
    setReloading(true);
    setReloadFailed(false);
    dropAll();
    await client.cancelQueries({ queryKey: key });
    try {
      const [rank] = await Promise.all([
        entryFor(chip, point).then(async (entry) => {
          const r = await rankCatalog(point, question, entry);
          noteShown(entry, r.order);
          return r;
        }),
        new Promise((done) => setTimeout(done, PULL_MIN_MS)),
      ]);
      client.setQueryData<{ pages: Page[]; pageParams: PageParam[] }>(key, {
        pages: [{ rank, places: rank.places }],
        pageParams: [FIRST],
      });
      setGeneration((g) => g + 1);
    } catch {
      setReloadFailed(true);
    } finally {
      setReloading(false);
    }
  };
  const onActive = useEffectEvent(() => {
    if (enabled && isStale(chip)) void reload();
  });
  useEffect(() => {
    const sub = AppState.addEventListener("change", (s) => {
      if (s === "active") onActive();
    });
    return () => sub.remove();
  }, []);
  return {
    ...query,
    places: uniquePlaces(query.data?.pages.map((p) => p.places) ?? []),
    /** The first page's rank: ad slots, lanes, the pre-shuffle order, the score switch. */
    rank: query.data?.pages[0]?.rank ?? null,
    reload,
    reloading,
    reloadFailed,
    /** Bumps on each successful reload, so the list remounts at the top. */
    generation,
  };
}

/** The map's places and its extra pins, for the families that are on, read
 *  at the sight (`at`, with the visible map). The last answer stays while a
 *  reload is in flight: the web dims the old cards, it never blanks them. */
export function useMapPlaces(at: { point: Point; bounds: MapBounds | null; n: number } | null, chip: ChipKey) {
  const familyKeys = familiesOf(chip);
  return useQuery({
    queryKey: discoveryKeys.map(at?.point ?? null, chip, at?.n ?? 0),
    queryFn: ({ signal }) => listPlaces(at?.point as Point, familyKeys, at?.bounds ?? null, signal),
    enabled: at !== null,
    placeholderData: keepPreviousData,
  });
}

export function useSaved() {
  const { guestId } = useSession();
  return useQuery({
    queryKey: discoveryKeys.saved(guestId),
    queryFn: ({ signal }) => listSaved(signal),
    enabled: guestId !== null,
  });
}

/** Save or unsave: shown at once, put back if it fails, then re-read. */
export function useToggleSaved() {
  const { guestId } = useSession();
  const client = useQueryClient();
  const key = discoveryKeys.saved(guestId);
  return useMutation({
    mutationFn: ({ place, on }: { place: CatalogPlace; on: boolean }) => setSaved(place.id, on),
    onMutate: async ({ place, on }) => {
      await client.cancelQueries({ queryKey: key });
      const before = client.getQueryData<SavedPlaces>(key);
      client.setQueryData<SavedPlaces>(key, withSaved(before, place, on));
      return { before };
    },
    onError: (_err, _vars, context) => client.setQueryData(key, context?.before),
    onSettled: () => client.invalidateQueries({ queryKey: key }),
  });
}

/** THE SAVE THAT SENT THEM TO SIGN IN, FINISHED (MESITA-5511, the web's
 *  PendingSignIntent, MESITA-4246 H6): once the guest is back with an
 *  account past onboarding, a Save asked for while signed out is made. */
export function usePendingSave(): void {
  const { gate, member } = useGate();
  const { guestId } = useSession();
  const client = useQueryClient();
  useEffect(() => {
    if (gate !== "open" || !member) return;
    const intent = takeSignIntent();
    if (intent?.kind !== "save") return;
    // Nothing on screen shows this save until it lands, so a failure says
    // so: the heart stays empty and the guest knows to tap it again.
    void setSaved(intent.placeId, true)
      .then(() => client.invalidateQueries({ queryKey: discoveryKeys.saved(guestId) }))
      .catch(() => Alert.alert(i18n.t("home.catalog.saveFailed")));
  }, [gate, member, guestId, client]);
}

export function withSaved(saved: SavedPlaces | undefined, place: CatalogPlace, on: boolean): SavedPlaces {
  const ids = (saved?.ids ?? []).filter((id) => id !== place.id);
  const places = (saved?.places ?? []).filter((p) => p.id !== place.id);
  const truncated = saved?.truncated ?? false;
  return on ? { ids: [place.id, ...ids], places: [place, ...places], truncated } : { ids, places, truncated };
}

export function useRecordShare() {
  return useMutation({ mutationFn: recordShare });
}

/** The member's share code (MESITA-5060); null for a visitor or before it lands. */
export function useShareCode(): string | null {
  const guestId = useSession().guestId;
  const member = guestId !== null;
  const q = useQuery({ queryKey: ["share-code", guestId], queryFn: getShareCode, enabled: member, staleTime: Infinity });
  return member ? (q.data ?? null) : null;
}

/** `sessionToken` groups one search's keystrokes for Google's billing. The
 *  search leaves once typing has rested the server's idle seconds (the web's
 *  Word idle, 1 s until the first answer names it). */
export function usePlaceSearch(input: string, sessionToken: string, member: boolean, origin: Point | null) {
  const term = input.trim();
  const [idleMs, setIdleMs] = useState(1000);
  // A rested term carries the session it was typed in. A renewed token (a
  // pick, an open, a clear) applies from the next keystroke: the open term
  // is never searched again, as on the web.
  const [rested, setRested] = useState({ term, token: sessionToken });
  const rest = useEffectEvent(() => setRested({ term, token: sessionToken }));
  // A pick, a clear or a term under 2 ends the search at once (the web's
  // setPredictions([])): adjusted during render, React's documented pattern.
  if (term.length < 2 && rested.term !== "") setRested({ term: "", token: sessionToken });
  useEffect(() => {
    const id = setTimeout(rest, idleMs);
    return () => clearTimeout(id);
  }, [term, idleMs]);
  const settled = rested.term;
  const query = useQuery({
    queryKey: ["place-search", settled, rested.token],
    queryFn: async ({ signal }) => {
      const answer = await suggestPlaces(settled, rested.token, origin, signal);
      if (answer.idleSec !== null) setIdleMs(Math.round(answer.idleSec * 1000));
      return answer.rows;
    },
    enabled: member && settled.length >= 2,
    // Never fetched again by focus, reconnect or remount, even after an
    // error: its session may have ended. Try again still refetches.
    staleTime: "static",
    // The last rows stay while the next search runs, but never across a
    // search that ended (a pick or a clear empties the list, as on the web).
    placeholderData: (previous, previousQuery) =>
      previousQuery?.queryKey[2] === rested.token && term.length >= 2 ? previous : undefined,
  });
  // Waiting out the idle counts as searching (the web's spinner shows at once).
  return { ...query, waiting: term.length >= 2 && term !== settled };
}

/** The Location window's search waits this long after the last keystroke
 *  (the web's LocationChooser). */
const LOCATION_IDLE_MS = 250;
/** The most matches the window lists (the web's slice(0, 8)). */
const LOCATION_ROWS = 8;

/** The Location window's search (the web's LocationChooser): one Google
 *  call per rested term of 2 or more, inside the window's billing session,
 *  ranked around `origin` (the active point, else the device's, else
 *  Monterrey). `waiting` is true while a typed term has not rested yet. */
export function useLocationSearch(input: string, sessionToken: string, member: boolean, origin: Point) {
  const term = input.trim();
  const [settled, setSettled] = useState(term);
  useEffect(() => {
    const id = setTimeout(() => setSettled(term), LOCATION_IDLE_MS);
    return () => clearTimeout(id);
  }, [term]);
  const query = useQuery({
    queryKey: discoveryKeys.locations(settled),
    // `origin` only biases the ranking: a new point never re-runs a search.
    queryFn: async ({ signal }) => (await suggestLocations(settled, sessionToken, origin, signal)).slice(0, LOCATION_ROWS),
    enabled: member && settled.length >= 2 && term.length >= 2,
    // A term asked once is never asked again while the app runs (a typed-back
    // term, a remount): each ask is a Google call. Try again still refetches.
    staleTime: "static",
    placeholderData: keepPreviousData,
  });
  return { ...query, waiting: term.length >= 2 && term !== settled };
}

/** `sessionToken` closes the search's billing session with the pick (a
 *  search that has none, such as a map row, leaves it out). */
export function useResolveLocation(sessionToken?: string) {
  return useMutation({ mutationFn: (placeId: string) => resolveLocation(placeId, sessionToken) });
}

const savedPinsQuery = {
  queryKey: discoveryKeys.savedPins,
  queryFn: ({ signal }: { signal?: AbortSignal }) => listSavedPins(signal),
};

export function useSavedPins(member: boolean) {
  return useQuery({ ...savedPinsQuery, enabled: member });
}

/** Eight pins the guest named, and none to drop: a new one waits until the
 *  guest removes one. */
export class PinsFullError extends Error {
  constructor() {
    super("saved pins full");
    this.name = "PinsFullError";
  }
}

const isFull = (err: unknown) => err instanceof EdgeError && err.code === "full";

/** A new pin makes room first, as the web's addSavedLocation: the server
 *  refuses a ninth (409 full), so the oldest unnamed pin that is not the
 *  active location goes before the save. */
async function saveWithRoom(pin: SavedPin, list: readonly SavedPin[], active: Point | null | undefined) {
  if (!list.some((p) => p.id === pin.id)) {
    const drop = pinToDrop(list, active);
    if (drop === undefined) throw new PinsFullError();
    if (drop) await removePin(drop.id);
  }
  await savePin(pin);
}

export function useSavePin() {
  const client = useQueryClient();
  const active = useActiveLocation().location;
  return useMutation({
    mutationFn: async (pin: SavedPin) => {
      const known = await client.ensureQueryData(savedPinsQuery);
      try {
        await saveWithRoom(pin, known, active);
      } catch (err) {
        if (!isFull(err)) throw err;
        // Another device saved since the list was read: read it again, once.
        const fresh = await client.fetchQuery({ ...savedPinsQuery, staleTime: 0 });
        try {
          await saveWithRoom(pin, fresh, active);
        } catch (again) {
          throw isFull(again) ? new PinsFullError() : again;
        }
      }
    },
    onSettled: () => client.invalidateQueries({ queryKey: discoveryKeys.savedPins }),
  });
}

/** Remove a saved pin: gone from the list at once, put back if it fails. */
export function useRemovePin() {
  const client = useQueryClient();
  const key = discoveryKeys.savedPins;
  return useMutation({
    mutationFn: (id: string) => removePin(id),
    onMutate: async (id) => {
      await client.cancelQueries({ queryKey: key });
      const before = client.getQueryData<SavedPin[]>(key);
      client.setQueryData<SavedPin[]>(key, before?.filter((pin) => pin.id !== id));
      return { before };
    },
    onError: (_err, _id, context) => client.setQueryData(key, context?.before),
    onSettled: () => client.invalidateQueries({ queryKey: key }),
  });
}

/** Names a dropped pin once the map settles there; disabled while it moves
 *  or has no point yet (the pin picker, MESITA-5388). Keyed to the ~11 m pin
 *  snap, so a tiny jiggle after the settle does not ask Google again. */
export function useReverseGeocodePin(point: Point | null, settled: boolean) {
  return useQuery({
    queryKey: discoveryKeys.pinName(point),
    queryFn: ({ signal }) => reverseGeocodePin(point as Point, signal),
    enabled: settled && point !== null,
    staleTime: "static",
  });
}

/** The area under the device fix, for "Current location · area"; keyed to
 *  a ~110 m cell so walking a block does not ask again. Null when unnamed. */
export function useHereName(point: Point | null): string | null {
  const q = useQuery({
    queryKey: ["discovery", "here", point?.lat.toFixed(3) ?? null, point?.lng.toFixed(3) ?? null] as const,
    queryFn: ({ signal }) => reverseGeocodeHere(point as Point, signal),
    enabled: point !== null,
    staleTime: "static",
    retry: false,
  });
  return q.data ?? null;
}
