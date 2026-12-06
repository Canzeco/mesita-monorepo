// Favorites store. Persists which place ids the consumer has bookmarked
// to localStorage so the state survives reloads. Module-scope state +
// useSyncExternalStore is the canonical React 18+ pattern for "subscribe
// to a value outside React" without the setState-in-useEffect anti-pattern.
//
// Saving is a BOOKMARK, and since Social v1 (MESITA-2442) the server holds it:
// a `saved` row in place_activity. This browser's set is a CACHE: a toggle
// paints at once and writes through the remote sink (setSavedPlacesRemote,
// wired by ConsumerLocalDataGuard), and syncSavedPlaces() adopts the server's
// set on every shell mount. A Google-only card (`g:<id>`) has no place row
// yet, so its save stays local only.

import { useCallback, useSyncExternalStore } from "react";
import { currentViewer, requestSignIn } from "@/lib/anonymous";
import { useViewer } from "@/lib/identity-context";
import { EFError } from "@/lib/api/_invoke";

const STORAGE_KEY = "mesita:saved-places";
const PREVIEW_STORAGE_KEY = "mesita:saved-place-previews";
// Set once this browser's pre-server saves were pushed up (MESITA-2442).
const SYNCED_KEY = "mesita:saved-places-synced";

const UUID_RE =
  /^[0-9a-f]{8}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{12}$/i;

/** Where a save is written through. Null until the shell wires it. */
type SavedRemote = (placeId: string, saved: boolean) => void;
let remote: SavedRemote | null = null;

export function setSavedPlacesRemote(fn: SavedRemote | null): void {
  remote = fn;
}

// WHAT THIS BROWSER JUST WROTE (MESITA-4903): a server list read while a change
// was in flight may predate it, so a sync lays these over its snapshot. Only
// changes sent since shortly before the read began count: an older one that
// failed still yields to the server.
const WRITE_SETTLE_MS = 10_000;
const recent = new Map<string, { saved: boolean; at: number }>();
// Bumped when the account changes: a sync begun before it is dropped.
let epoch = 0;

function writeThrough(placeId: string, saved: boolean) {
  if (!remote || !UUID_RE.test(placeId)) return;
  recent.delete(placeId); // keep insertion order = newest last
  recent.set(placeId, { saved, at: Date.now() });
  remote(placeId, saved);
}

type Listener = () => void;

// Cache holds a frozen Set reference. Mutations replace the reference so
// useSyncExternalStore detects the change — Set mutation in-place would
// keep returning the same reference and React would skip the re-render.
let cache: ReadonlySet<string> = new Set();
let hydrated = false;
const listeners = new Set<Listener>();

function readFromStorage(): Set<string> {
  if (typeof window === "undefined") return new Set();
  try {
    const raw = window.localStorage.getItem(STORAGE_KEY);
    if (!raw) return new Set();
    const arr = JSON.parse(raw) as unknown;
    if (!Array.isArray(arr)) return new Set();
    return new Set(arr.filter((x): x is string => typeof x === "string"));
  } catch {
    return new Set();
  }
}

function writeToStorage(set: ReadonlySet<string>) {
  if (typeof window === "undefined") return;
  try {
    window.localStorage.setItem(STORAGE_KEY, JSON.stringify([...set]));
  } catch {
    /* quota / private mode — degrade silently */
  }
}

function ensureHydrated() {
  if (hydrated || typeof window === "undefined") return;
  cache = readFromStorage();
  hydrated = true;
}

function emit() {
  for (const l of listeners) l();
}

// Cross-tab sync: a save in tab B should reflect in tab A. One listener serves
// every subscriber: it is attached with the first and removed with the last.
function onStorage(e: StorageEvent) {
  if (e.key !== STORAGE_KEY) return;
  cache = readFromStorage();
  emit();
}

function subscribe(listener: Listener): () => void {
  ensureHydrated();
  if (listeners.size === 0) window.addEventListener("storage", onStorage);
  listeners.add(listener);
  return () => {
    listeners.delete(listener);
    if (listeners.size === 0) window.removeEventListener("storage", onStorage);
  };
}

function getSnapshot(): ReadonlySet<string> {
  ensureHydrated();
  return cache;
}

function getServerSnapshot(): ReadonlySet<string> {
  // Empty set on the server so SSR + first client paint match. The real
  // saved set hydrates in after mount via subscribe → cache read.
  return EMPTY;
}

const EMPTY: ReadonlySet<string> = new Set();

// Whether the localStorage read has happened yet, as a subscribable value.
//
// Load-bearing for empty states: because getServerSnapshot() is an empty set
// BY DESIGN (SSR and first client paint must agree), any surface that branches
// on `savedIds.size === 0` paints its "nothing saved" state for one frame to
// every consumer who actually has saves. Branch on `hydrated` first and show a
// skeleton until it flips.
//
// The flip is driven by subscribe(): React re-reads every snapshot right after
// subscribing, and subscribe() calls ensureHydrated() before returning — so
// the false → true transition always produces exactly one re-render.
function getHydratedSnapshot(): boolean {
  ensureHydrated();
  return hydrated;
}

function getHydratedServerSnapshot(): boolean {
  return false;
}

function readPreviewStorage<T extends { id: string }>(): Map<string, T> {
  if (typeof window === "undefined") return new Map();
  try {
    const raw = window.localStorage.getItem(PREVIEW_STORAGE_KEY);
    if (!raw) return new Map();
    const parsed = JSON.parse(raw) as unknown;
    if (!parsed || typeof parsed !== "object" || Array.isArray(parsed)) {
      return new Map();
    }
    const map = new Map<string, T>();
    for (const [id, value] of Object.entries(parsed)) {
      if (value && typeof value === "object") {
        map.set(id, value as T);
      }
    }
    return map;
  } catch {
    return new Map();
  }
}

function writePreviewStorage<T extends { id: string }>(map: Map<string, T>) {
  if (typeof window === "undefined") return;
  try {
    // Likes are Home's live faces (MESITA-5226): never cached on the device.
    const obj = Object.fromEntries(
      [...map.entries()].map(([id, v]) => {
        const { likes: _likes, ...rest } = v as T & { likes?: unknown };
        return [id, rest];
      }),
    );
    window.localStorage.setItem(PREVIEW_STORAGE_KEY, JSON.stringify(obj));
  } catch {
    /* quota / private mode — degrade silently */
  }
}

// AN ANONYMOUS SAVE IS A SIGN-IN (MESITA-4246): nothing is written, not even
// on this device; the visitor goes to Sign and the save is applied when they
// come back onboarded (PendingSignIntent).
function anonymousSave(placeId: string): boolean {
  if (currentViewer() !== "anonymous") return false;
  requestSignIn(UUID_RE.test(placeId) ? { kind: "save", placeId } : null);
  return true;
}

function toggleSavedPlace(placeId: string): boolean {
  ensureHydrated();
  // A signed-out tap is a save intent whatever the last account's cache holds
  // (the hook reads it empty): it asks to sign in and touches nothing.
  if (anonymousSave(placeId)) return false;
  const next = new Set(cache);
  let nowSaved: boolean;
  if (next.has(placeId)) {
    next.delete(placeId);
    nowSaved = false;
  } else {
    next.add(placeId);
    nowSaved = true;
  }
  cache = next;
  writeToStorage(cache);
  if (!nowSaved) removeSavedPlacePreview(placeId);
  emit();
  writeThrough(placeId, nowSaved);
  return nowSaved;
}

function setPlaceSaved(placeId: string, saved: boolean): void {
  if (saved && anonymousSave(placeId)) return;
  if (setLocal(placeId, saved)) writeThrough(placeId, saved);
}

/** The cache alone; true when it changed. */
function setLocal(placeId: string, saved: boolean): boolean {
  ensureHydrated();
  const has = cache.has(placeId);
  if (has === saved) return false;
  const next = new Set(cache);
  if (saved) next.add(placeId);
  else next.delete(placeId);
  cache = next;
  writeToStorage(cache);
  if (!saved) removeSavedPlacePreview(placeId);
  emit();
  return true;
}

// Forget ONE place — drop it from the saved set and from the preview cache.
//
// The surgical counterpart to clearSavedPlacesLocal(): used when a specific id
// turns out to be dead server-side (consumer-place-get 404s on it), so the
// tile that pointed at it stops existing instead of bouncing the guest again.
// A tile links by slug when it has one, so the dead address may be either.
// Both stores are keyed by place id — the set drives the row, the preview map
// drives its thumbnail/name — so forgetting means clearing both.
export function forgetSavedPlace(idOrSlug: string): void {
  // Local only: the place row is gone, and its activity went with it.
  const ids = new Set([idOrSlug]);
  for (const [id, p] of readPreviewStorage<{ id: string; slug?: string }>())
    if (p.slug === idOrSlug) ids.add(id);
  for (const id of ids) {
    removeSavedPlacePreview(id);
    setLocal(id, false);
  }
}

// Wipe the localStorage-backed saved set + previews and reset the in-memory
// cache, then notify subscribers. Called when the signed-in consumer changes
// (see consumer-local-reset.ts): these saves live only in the browser, so
// they outlive both a sign-out and a server-side admin database reset
// wipe. Without this, a fresh consumer signing in on the same browser — or
// the same operator re-creating an account after a DB reset — inherits the
// previous consumer's favorites (stale places from the old data). Setting
// hydrated = true keeps a later ensureHydrated() from re-reading the (now
// cleared) storage.
export function clearSavedPlacesLocal(): void {
  if (typeof window !== "undefined") {
    try {
      window.localStorage.removeItem(STORAGE_KEY);
      window.localStorage.removeItem(PREVIEW_STORAGE_KEY);
      window.localStorage.removeItem(SYNCED_KEY);
    } catch {
      /* private mode — nothing to clear */
    }
  }
  recent.clear();
  epoch += 1;
  cache = new Set();
  hydrated = true;
  emit();
}

/**
 * Adopt the server's saved set (MESITA-2442). `server` is newest first, with
 * the cards of the places still listed. The first sync in a browser also
 * pushes the saves made before the server held them, once. Google-only saves
 * (not place rows) stay. Never throws: a failed read keeps the cache.
 */
export async function syncSavedPlaces<T extends { id: string }>(
  read: () => Promise<{ ids: string[]; places: T[]; truncated?: boolean }>,
  push: (placeId: string) => Promise<unknown>,
): Promise<void> {
  if (typeof window === "undefined") return;
  const begun = epoch;
  const since = Date.now() - WRITE_SETTLE_MS;
  let server: { ids: string[]; places: T[]; truncated?: boolean };
  try {
    server = await read();
  } catch {
    return;
  }
  if (begun !== epoch) return;
  ensureHydrated();
  let firstSync = false;
  try {
    firstSync = window.localStorage.getItem(SYNCED_KEY) == null;
  } catch {
    /* private mode — treat as synced so nothing is pushed twice */
  }
  const onServer = new Set(server.ids);
  const pushed: string[] = [];
  if (firstSync) {
    for (const id of cache) {
      if (!UUID_RE.test(id) || onServer.has(id)) continue;
      // A cut list (MESITA-6159) is not the whole list: an id it omits may be saved.
      if (server.truncated) continue;
      // Unsaved while the pushes ran: never push it back.
      if (!cache.has(id)) continue;
      try {
        await push(id);
        pushed.push(id);
      } catch (err) {
        // A definite 4xx: the place is gone, it drops out below. Anything
        // else (offline, 5xx) leaves the save unpushed: stop before SYNCED_KEY
        // is written or the cache replaced, so the next sync retries.
        const gone =
          err instanceof EFError &&
          err.status !== null &&
          err.status >= 400 &&
          err.status < 500;
        if (!gone) return;
      }
      if (begun !== epoch) return;
    }
    try {
      window.localStorage.setItem(SYNCED_KEY, "1");
    } catch {
      /* best effort */
    }
  }
  // Insertion order is oldest first (savedPlaceList reverses it).
  const next = new Set<string>([...server.ids].reverse());
  for (const id of pushed) next.add(id);
  for (const [id, w] of recent) {
    if (w.at < since) continue;
    next.delete(id);
    if (w.saved) next.add(id);
  }
  for (const id of cache) if (!UUID_RE.test(id)) next.add(id);
  // The server's list was cut at its cap: the saves it did not send stay as cached.
  if (server.truncated) for (const id of cache) next.add(id);
  // A DISABLED PLACE LEAVES SAVED (Pato, MESITA-4616: "if i disable a place …
  // it must not be visible in the consumer app even if its saved"). The
  // server returns cards only for listed places; a saved id with no card is
  // unlisted (or gone), so its cached card goes and the row stops drawing it.
  // The save stays: re-enabling the place brings it back. Nothing is said.
  // A card outlives its save nowhere: only the new saved set keeps one.
  const map = readPreviewStorage<T>();
  const listed = new Set(server.places.map((p) => p.id));
  for (const id of server.ids) if (!listed.has(id)) map.delete(id);
  for (const p of server.places) map.set(p.id, p);
  for (const id of [...map.keys()]) if (!next.has(id)) map.delete(id);
  writePreviewStorage(map);
  cache = next;
  hydrated = true;
  writeToStorage(cache);
  emit();
}

export function upsertSavedPlacePreview<T extends { id: string }>(
  place: T,
): void {
  if (typeof window === "undefined") return;
  const map = readPreviewStorage<T>();
  map.set(place.id, place);
  writePreviewStorage(map);
}

/** The card of a place saved with no card in hand (the profile's heart,
 *  MESITA-4917), read after the save: Saved draws it when it lands. Dropped
 *  when the place was unsaved meanwhile. */
export function addSavedPlaceCard<T extends { id: string }>(place: T): void {
  ensureHydrated();
  if (!cache.has(place.id)) return;
  upsertSavedPlacePreview(place);
  // A new reference: the lists read the cards only when the set changes.
  cache = new Set(cache);
  emit();
}

export function removeSavedPlacePreview(placeId: string): void {
  if (typeof window === "undefined") return;
  const map = readPreviewStorage<{ id: string }>();
  if (!map.delete(placeId)) return;
  writePreviewStorage(map);
}

export function readSavedPlacePreviews<T extends { id: string }>(): Map<
  string,
  T
> {
  return readPreviewStorage<T>();
}

// React hook — returns the live set + helpers. Re-renders whenever any
// caller mutates the store via toggleSavedPlace / setPlaceSaved.
export function useSavedPlaces() {
  const stored = useSyncExternalStore(
    subscribe,
    getSnapshot,
    getServerSnapshot,
  );
  // SIGNED OUT, NOTHING IS SAVED (Pato, 2026-11-18, MESITA-4325: "anonymous
  // users are not supposed to be able to save shit"). A visitor can't save
  // (toggle asks to sign in), but this browser's cache still held the last
  // account's hearts and painted them red after it signed out. Without an
  // account the set reads empty; the cache stays for that account's return.
  const signedOut = useViewer() === "anonymous";
  const savedIds = signedOut ? EMPTY : stored;
  // `false` until the localStorage read lands. Gate empty states on this or
  // they flash to everyone who has saves — see getHydratedSnapshot above.
  const hydrated = useSyncExternalStore(
    subscribe,
    getHydratedSnapshot,
    getHydratedServerSnapshot,
  );
  const isSaved = useCallback((id: string) => savedIds.has(id), [savedIds]);
  const toggle = useCallback((id: string) => toggleSavedPlace(id), []);
  const setSaved = useCallback(
    (id: string, saved: boolean) => setPlaceSaved(id, saved),
    [],
  );
  return { savedIds, hydrated, isSaved, toggle, setSaved };
}
