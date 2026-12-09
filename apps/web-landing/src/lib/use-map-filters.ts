"use client";

// Search-map filter store (imported from the old guest web's
// lib/use-map-filters.ts, f89818baa^; MESITA-6438): the families, none (All)
// or one (MESITA-2903; one at a time from MESITA-2412). It lives in this tab's
// sessionStorage and names nobody. A persisted v6 blob's
// `placesScope` (MESITA-2298) and `minReviews` (MESITA-2417, the operator's
// now) are ignored.

import { useSyncExternalStore } from "react";
import { MAP_FILTER_DEFAULTS, type MapFilters } from "@/lib/map-filters-engine";
import { FILTERABLE_PLACE_FAMILIES, type FamilyKey } from "@/lib/place-families";

// v6: v5 held `resultLimit` (How many). That stop is the operator's source
// switches' (MESITA-2703) again; this key holds `familyKeys` only
// (readPersisted forces `special` to null). Bumping rather than widening the
// parser drops a forgotten How many from a v5 session instead of pretending
// it is still a guest knob. sessionStorage, so the cost of the bump is one
// forgotten sheet state.
const STORAGE_KEY = "mesita_map_filters_v6";
// Hydrate from the FILTERABLE twenty-five, never `undefined`.
// A persisted key the sheet no longer renders is a filter the guest cannot
// see or clear (MESITA-1857).
const KNOWN_FAMILY_KEYS = new Set<string>(
  FILTERABLE_PLACE_FAMILIES.map((f) => f.key),
);

function readPersisted(): MapFilters {
  if (typeof window === "undefined") return MAP_FILTER_DEFAULTS;
  try {
    const raw = window.sessionStorage.getItem(STORAGE_KEY);
    if (!raw) return MAP_FILTER_DEFAULTS;
    const parsed = JSON.parse(raw) as Partial<
      Record<keyof MapFilters, unknown>
    >;
    return {
      familyKeys: Array.isArray(parsed.familyKeys)
        ? (parsed.familyKeys as unknown[]).filter(
            (k): k is FamilyKey =>
              typeof k === "string" && KNOWN_FAMILY_KEYS.has(k),
          )
        : [],
      // No Saved (MESITA-4786) and no Nearby (MESITA-5199) on Search: a
      // stored special reads as none.
      special: null,
    };
  } catch {
    return MAP_FILTER_DEFAULTS;
  }
}

let state: MapFilters = readPersisted();
const listeners = new Set<() => void>();

function persist() {
  if (typeof window === "undefined") return;
  try {
    window.sessionStorage.setItem(STORAGE_KEY, JSON.stringify(state));
  } catch {
    // ignore storage failures
  }
}

function emit() {
  for (const listener of listeners) listener();
}

function subscribe(listener: () => void): () => void {
  listeners.add(listener);
  return () => {
    listeners.delete(listener);
  };
}

function patchMapFilters(partial: Partial<MapFilters>) {
  const next = { ...state, ...partial };
  // A pick that changes nothing (the lit All chip again) must not wake the
  // catalog: every subscriber would reload it.
  if (
    next.special === state.special &&
    next.familyKeys.length === state.familyKeys.length &&
    next.familyKeys.every((k, i) => k === state.familyKeys[i])
  ) {
    return;
  }
  state = next;
  persist();
  emit();
}

/** The chip row's one-tap pick: that family ALONE (MESITA-2412). Picking
 *  it again when it is the only one goes back to All. The Menu does
 *  the same (`setMapFamilies` with one key, or none for All;
 *  MESITA-4469). */
export function selectMapFamily(key: FamilyKey) {
  patchMapFilters({
    familyKeys: state.familyKeys.length === 1 && state.familyKeys[0] === key ? [] : [key],
    special: null,
  });
}

/** The Menu's pick (MESITA-4469): one family, or none for All.
 *  Unknown keys are dropped. An old session may still hold several; the
 *  next pick replaces them. */
export function setMapFamilies(keys: readonly FamilyKey[]) {
  patchMapFilters({
    familyKeys: [...new Set(keys)].filter((k) => KNOWN_FAMILY_KEYS.has(k)),
    special: null,
  });
}

/** All Families: no family cut at all, the default (MESITA-2298). */
export function clearMapFamilies() {
  patchMapFilters({ familyKeys: [], special: null });
}

export function useMapFilters(): MapFilters {
  return useSyncExternalStore(
    subscribe,
    () => state,
    () => MAP_FILTER_DEFAULTS,
  );
}
