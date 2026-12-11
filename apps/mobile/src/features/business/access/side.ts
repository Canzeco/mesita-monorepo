import { useSyncExternalStore } from "react";

import { plain } from "@/lib/storage";

// THE LAST SIDE AND THE LAST PLACE (docs/mobile-app/business-side.md): the app reopens on the side it
// was left on, and the Business menu works on the place last opened. Both
// are preferences on this device (`plain`), never personal data.

export type Side = "mesita" | "business";
export type NamedPlace = { id: string; name: string | null; photo: string | null };

const SIDE_KEY = "mesita.business.side";
const PLACE_KEY = "mesita.business.place";

export async function readSide(): Promise<Side> {
  try {
    return (await plain.get(SIDE_KEY)) === "business" ? "business" : "mesita";
  } catch {
    return "mesita";
  }
}

export function writeSide(side: Side): void {
  void Promise.resolve(plain.set(SIDE_KEY, side)).catch(() => undefined);
}

let place: NamedPlace | null = null;
let loaded = false;
const listeners = new Set<() => void>();

function subscribe(fn: () => void) {
  listeners.add(fn);
  if (!loaded) {
    loaded = true;
    void Promise.resolve(plain.get(PLACE_KEY))
      .then((raw) => {
        const v = raw ? (JSON.parse(raw) as Partial<NamedPlace>) : null;
        // A pick made before storage answered wins.
        if (place === null && v && typeof v.id === "string") set({ id: v.id, name: v.name ?? null, photo: v.photo ?? null }, false);
      })
      .catch(() => undefined);
  }
  return () => void listeners.delete(fn);
}

function set(next: NamedPlace | null, save = true) {
  if (place?.id === next?.id && place?.name === next?.name && place?.photo === next?.photo) return;
  place = next;
  if (save) {
    const write = next ? plain.set(PLACE_KEY, JSON.stringify(next)) : plain.remove(PLACE_KEY);
    void Promise.resolve(write).catch(() => undefined);
  }
  listeners.forEach((fn) => fn());
}

/** Makes this the place the menu works on (the web's selectShellPlace). */
export function rememberPlace(next: NamedPlace): void {
  set(next);
}

/** Forgets the pick if it is this place: it answered 404. */
export function forgetPlace(id: string): void {
  if (place?.id === id) set(null);
}

export function useLastPlace(): NamedPlace | null {
  return useSyncExternalStore(subscribe, () => place, () => null);
}
