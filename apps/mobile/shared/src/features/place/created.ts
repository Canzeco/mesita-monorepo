import { useSyncExternalStore } from "react";

// A Google place the guest added is a Mesita place from then on (the deleted
// web guest app's lib/created-places.ts, MESITA-2683). Every create passes through
// createPlace (api.ts), which notes it here; the lists that drew its Google
// card read this store and draw the Mesita card where it stood. Kept for the
// life of the app's run, like the lists it corrects.

/** Created places' Mesita ids, by Google Place ID. */
export type CreatedPlaceIds = ReadonlyMap<string, string>;

let created: CreatedPlaceIds = new Map();
const listeners = new Set<() => void>();

/** Note that Google place `gid` is now Mesita place `id`. */
export function rememberCreatedPlace(gid: string, id: string): void {
  if (!gid || !id || created.get(gid) === id) return;
  created = new Map(created).set(gid, id);
  listeners.forEach((notify) => notify());
}

function subscribe(notify: () => void): () => void {
  listeners.add(notify);
  return () => void listeners.delete(notify);
}

/** The places created so far; a list redraws when one lands. */
export function useCreatedPlaceIds(): CreatedPlaceIds {
  return useSyncExternalStore(subscribe, () => created, () => created);
}
