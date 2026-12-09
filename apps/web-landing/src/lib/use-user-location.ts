"use client";

// The browser's location, imported from the old guest web for Home on
// mesita.ai (MESITA-6436).

import { useCallback, useEffect, useRef, useSyncExternalStore } from "react";

export type Coords = { lat: number; lng: number };

/** Why the last ask brought no fix (MESITA-2437): the browser blocked the
 *  site (1), the device could not find itself (2, e.g. a Mac whose Location
 *  Services are off for the browser), it took too long (3), there is no
 *  geolocation at all, or the browser is still waiting on its "allow
 *  location?" prompt (MESITA-2616). A dropped error read as a dead button. */
export type LocationError =
  "denied" | "unavailable" | "timeout" | "unsupported" | "pending";

/** Why the device gave no location, and what fixes it. Home's sheet and
 *  Search's locate disc say these same words. */
export const LOCATION_HELP: Record<LocationError, string> = {
  denied:
    "Location is blocked for this site. Allow it from the icon beside the address bar, or pick a spot on the map.",
  unavailable:
    "Your device couldn't find you. Turn on Location Services for your browser, then tap Use my location.",
  timeout: "Finding you took too long. Tap Use my location to try again.",
  unsupported:
    "This browser can't share your location. Pick a spot on the map instead.",
  pending:
    "Your browser is waiting for you to allow location. Click Allow beside the address bar; Mesita picks it up by itself.",
};

/** NEVER HANG ON THE PROMPT (MESITA-2616). While the browser's permission
 *  prompt waits for the guest, `getCurrentPosition` does not answer at all
 *  (its timeout starts only after permission), and Home waited for that
 *  answer with a skeleton forever. After this long with no answer the ask
 *  counts as answered ("pending"); the real answer still wins when it lands. */
const STALL_MS = 5000;

/** GeolocationPositionError.code → our reason. */
export function locationErrorFromCode(code: number): LocationError {
  return code === 1 ? "denied" : code === 3 ? "timeout" : "unavailable";
}

const GEO_OPTS: PositionOptions = {
  enableHighAccuracy: false,
  timeout: 8000,
  maximumAge: 60_000,
};

/** The one retry after "unavailable" or "timeout" (MESITA-2615): any cached
 *  fix will do, and the device gets longer to find itself. */
const RETRY_OPTS: PositionOptions = {
  enableHighAccuracy: false,
  timeout: 15_000,
  maximumAge: Infinity,
};

/** THE LAST FIX, REMEMBERED FOR THE TAB'S SESSION (MESITA-3014). Home held
 *  its first catalog request up to STALL_MS for a GPS answer on every hard
 *  load. A fix from the last ten minutes starts the store instead; the live
 *  ask still runs and replaces it. sessionStorage, so it never outlives the
 *  tab, and every access is guarded (no window in tests and on the server,
 *  storage blocked in private mode). */
const LAST_FIX_KEY = "mesita:last-fix";
const LAST_FIX_MAX_AGE_MS = 10 * 60 * 1000;

function readLastFix(now = Date.now()): Coords | null {
  if (typeof window === "undefined") return null;
  try {
    const raw = window.sessionStorage.getItem(LAST_FIX_KEY);
    if (!raw) return null;
    const v = JSON.parse(raw) as { lat?: unknown; lng?: unknown; at?: unknown };
    if (
      typeof v.lat !== "number" ||
      typeof v.lng !== "number" ||
      typeof v.at !== "number" ||
      now - v.at > LAST_FIX_MAX_AGE_MS
    ) {
      return null;
    }
    return { lat: v.lat, lng: v.lng };
  } catch {
    return null;
  }
}

function writeLastFix(fix: Coords, now = Date.now()): void {
  if (typeof window === "undefined") return;
  try {
    window.sessionStorage.setItem(
      LAST_FIX_KEY,
      JSON.stringify({ lat: fix.lat, lng: fix.lng, at: now }),
    );
  } catch {
    /* storage blocked: the live ask still answers */
  }
}

/** NO FIX, REMEMBERED FOR THE TAB'S SESSION TOO (MESITA-6456). A visitor
 *  whose browser gave nothing (denied, or no answer by STALL_MS) waited that
 *  long again on every page load (a place opened from `/` is a full load),
 *  before Home fell back to Distrito Tec. The tab remembers the failure, so
 *  the next load starts on Distrito Tec at once while it asks again; a fix
 *  still wins when it lands, and clears this. */
const NO_FIX_KEY = "mesita:no-fix";

function readNoFix(): boolean {
  if (typeof window === "undefined") return false;
  try {
    return window.sessionStorage.getItem(NO_FIX_KEY) === "1";
  } catch {
    return false;
  }
}

function writeNoFix(failed: boolean): void {
  if (typeof window === "undefined") return;
  try {
    if (failed) window.sessionStorage.setItem(NO_FIX_KEY, "1");
    else window.sessionStorage.removeItem(NO_FIX_KEY);
  } catch {
    /* storage blocked: the stall still answers */
  }
}

let coordsState: Coords | null = readLastFix();
let locatingState = false;
let errorState: LocationError | null = null;
let asked = false;
// An ask has ended with no fix (in this tab's session, MESITA-6456). It
// stays true through a later ask, so what stands in for the fix
// (MESITA-4558) does not flicker while one runs.
let failedOnce = coordsState === null && readNoFix();
let inflight: Promise<Coords | null> | null = null;
// Which ask is the newest (MESITA-2617): only it may report a failure.
let generation = 0;
let watchingPermission = false;
const listeners = new Set<() => void>();
// Every fix the browser hands back, the same coordinates included: a page
// that asked for a fix (the Search location disc) needs the answer even
// when the guest has not moved (MESITA-2440).
const fixListeners = new Set<(coords: Coords) => void>();

function emit() {
  for (const listener of listeners) listener();
}

export function sameCoords(a: Coords | null, b: Coords | null): boolean {
  if (!a || !b) return a === b;
  return a.lat === b.lat && a.lng === b.lng;
}

/** One browser ask: the position, or the reason it failed. */
function askOnce(
  opts: PositionOptions,
): Promise<{ pos: GeolocationPosition } | { error: LocationError }> {
  return new Promise((resolve) => {
    navigator.geolocation.getCurrentPosition(
      (pos) => resolve({ pos }),
      (err) => resolve({ error: locationErrorFromCode(err.code) }),
      opts,
    );
  });
}

/** ALLOWED LATER, LOCATED AT ONCE (MESITA-2615). A guest who unblocks the
 *  site from the browser's address bar should not have to reload or tap
 *  again: when the permission turns to "granted", ask. Browsers without the
 *  Permissions API for geolocation just skip this. */
function watchPermission() {
  if (watchingPermission) return;
  watchingPermission = true;
  try {
    void navigator.permissions
      ?.query({ name: "geolocation" })
      .then((status) => {
        status.addEventListener("change", () => {
          if (status.state === "granted" && !coordsState)
            void requestUserLocation();
        });
      })
      .catch(() => {});
  } catch {
    // No Permissions API: the guest taps "Use my location" again instead.
  }
}

/** The device gave no fix (`reason`): that is the answer. No location means
 *  no location; there is no network or city stand-in (MESITA-2626 removed
 *  MESITA-2625's IP estimate, which put every guest on Monterrey's centre).
 *  Only the newest ask may end "locating" or report the reason. */
function deviceGaveNothing(reason: LocationError, gen: number) {
  if (gen !== generation) return;
  failedOnce = true;
  writeNoFix(true);
  errorState = reason;
  locatingState = false;
  emit();
}

/** What the stalled ask means: "pending" while the permission is still
 *  "prompt" (or the Permissions API is missing), else the permission's own
 *  answer, "timeout" when location is allowed and the fix is just slow. */
async function stallReason(): Promise<LocationError> {
  try {
    const status = await navigator.permissions?.query({ name: "geolocation" });
    if (status?.state === "denied") return "denied";
    if (status?.state === "granted") return "timeout";
  } catch {
    // No Permissions API for geolocation: the prompt may well be up.
  }
  return "pending";
}

/** The store as the hooks read it. */
export function locationSnapshot(): {
  coords: Coords | null;
  locating: boolean;
  settled: boolean;
  error: LocationError | null;
} {
  return {
    coords: coordsState,
    locating: locatingState,
    settled: asked && !locatingState,
    error: errorState,
  };
}

export function requestUserLocation(): Promise<Coords | null> {
  asked = true;
  if (typeof navigator === "undefined" || !navigator.geolocation) {
    failedOnce = true;
    errorState = "unsupported";
    emit();
    return Promise.resolve(null);
  }
  watchPermission();
  // One live ask at a time: a second caller waits on the same answer. A
  // STALLED ask is not live (MESITA-2617): a tap after the cap asks the
  // browser again instead of joining an ask that may never answer.
  if (inflight && locatingState) return inflight;
  const gen = ++generation;
  locatingState = true;
  errorState = null;
  emit();
  // The cap covers the whole ask, the retry included (MESITA-2617).
  const stall = setTimeout(() => {
    if (gen !== generation || !locatingState) return;
    // "Waiting for you to allow" is true only while the browser's prompt is
    // up (MESITA-6115): a guest who already allowed location with a slow fix
    // coming is told it took long, a blocked site is told it is blocked.
    void stallReason().then((reason) => {
      // A fix or failure that landed during the lookup already answered.
      if (gen === generation && locatingState) deviceGaveNothing(reason, gen);
    });
  }, STALL_MS);
  const run: Promise<Coords | null> = (async () => {
    let answer = await askOnce(GEO_OPTS);
    // The device could not find itself or took too long: once more, longer,
    // taking any cached fix (MESITA-2615). A refusal is final; no retry.
    if (
      "error" in answer &&
      (answer.error === "unavailable" || answer.error === "timeout")
    ) {
      answer = await askOnce(RETRY_OPTS);
    }
    clearTimeout(stall);
    if (gen === generation) inflight = null;
    if ("error" in answer) {
      // Only the newest ask speaks for failure; an older one is stale.
      if (gen === generation) deviceGaveNothing(answer.error, gen);
      return null;
    }
    // A fix from any ask, old or new, wins.
    locatingState = false;
    const next = {
      lat: answer.pos.coords.latitude,
      lng: answer.pos.coords.longitude,
    };
    // SAME PLACE, SAME OBJECT (MESITA-2440). A fresh object for the same
    // coordinates read as a move to every effect keyed on it: the Search
    // map re-centred on the guest after they had panned away.
    const fix =
      coordsState && sameCoords(coordsState, next) ? coordsState : next;
    coordsState = fix;
    errorState = null;
    writeLastFix(fix);
    writeNoFix(false);
    emit();
    for (const listener of fixListeners) listener(fix);
    return fix;
  })();
  inflight = run;
  return run;
}

function subscribe(listener: () => void): () => void {
  listeners.add(listener);
  return () => {
    listeners.delete(listener);
  };
}

// EVERY READ THROUGH useSyncExternalStore (MESITA-2616). The hooks used to
// copy the store into useState at render and subscribe in an effect; the
// first ask (started by useUserLocation's own effect) emitted before the
// sibling hooks subscribed, so they kept "not asked": the box read "Use my
// location" while the browser was in fact locating.
const serverNull = () => null;
const serverFalse = () => false;

/** The device's fix, or null. NEVER ASKS BY ITSELF on the web (MESITA-6436):
 *  a visitor starts on Distrito Tec and the browser's prompt shows only after
 *  a tap on "Use my location" (lib/active-location.ts). The old guest web
 *  asked on every mount. */
export function useUserLocation(): Coords | null {
  return useSyncExternalStore(
    subscribe,
    () => locationSnapshot().coords,
    serverNull,
  );
}

export function useUserLocationLocating(): boolean {
  return useSyncExternalStore(
    subscribe,
    () => locationSnapshot().locating,
    serverFalse,
  );
}

/** True once the first ask has answered (a fix, a refusal, no geolocation
 *  at all, or no answer within STALL_MS): before that, no fix means "not
 *  yet", not "none". */
export function useUserLocationSettled(): boolean {
  return useSyncExternalStore(
    subscribe,
    () => locationSnapshot().settled,
    serverFalse,
  );
}

/** True while the device has no fix and an ask has already failed. Never
 *  starts an ask itself. */
export function useNoDeviceFix(): boolean {
  return useSyncExternalStore(
    subscribe,
    () => failedOnce && coordsState === null,
    serverFalse,
  );
}

/** The last ask's failure, or null (none yet, or a fix). */
export function useUserLocationError(): LocationError | null {
  return useSyncExternalStore(
    subscribe,
    () => locationSnapshot().error,
    serverNull,
  );
}
export function useLocateUser(): () => void {
  return useCallback(() => {
    void requestUserLocation();
  }, []);
}

/** Call `onFix` with every fix that lands from now on. The callback runs
 *  from the browser's answer, not from a render, so it may set state. */
export function useOnUserFix(onFix: (coords: Coords) => void): void {
  const latest = useRef(onFix);
  useEffect(() => {
    latest.current = onFix;
  }, [onFix]);
  useEffect(() => {
    const listener = (coords: Coords) => latest.current(coords);
    fixListeners.add(listener);
    return () => {
      fixListeners.delete(listener);
    };
  }, []);
}
