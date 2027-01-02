import * as Location from "expo-location";
import { createContext, use, useCallback, useEffect, useEffectEvent, useRef, useState, type ReactNode } from "react";
import { AppState } from "react-native";

import { plain } from "@/lib/storage";

import { migrateStoredChoice } from "./cities";
import { findDevice, HERE, metresBetween } from "./device";
import { type Kind, type Lens } from "./filters";
import { readActiveLocation, withDefaultLocation, type ActiveLocation } from "./model";

const NAME = "mesita.location";
/** How far the phone moves before Current location takes its new point. */
const MOVED_M = 100;

type Value = {
  /** Undefined until the device's storage has answered. */
  location: ActiveLocation | undefined;
  choose: (location: ActiveLocation) => void;
  /** Home's top bar: Nearby at first (MESITA-5176). */
  lens: Lens;
  selectLens: (lens: Lens) => void;
  /** Puts Home back on Nearby, every place (MESITA-6251): the bar's Home
   *  always lands there. */
  openHome: () => void;
  /** Home's filter: All, Premier or Partners. Switching the lens keeps it. */
  kind: Kind;
  selectKind: (kind: Kind) => void;
  /** Search keeps its own filter, All at first. */
  mapKind: Kind;
  selectMapKind: (kind: Kind) => void;
};

const Context = createContext<Value | null>(null);

/** Home's choices, provided at the root: Home reads them, the Location
 *  window writes them. */
export function LocationProvider({ children }: { children: ReactNode }) {
  const [location, setLocation] = useState<ActiveLocation | undefined>(undefined);
  // HOME ALWAYS OPENS ON NEARBY (Pato, 2026-12-06, MESITA-6251).
  const [lens, setLens] = useState<Lens>("nearby");
  const [kind, setKind] = useState<Kind>("all");
  const [mapKind, setMapKind] = useState<Kind>("all");
  const selectMapKind = useCallback((next: Kind) => setMapKind((now) => (now === next ? "all" : next)), []);
  // GO HOME RESETS FIRST (MESITA-5436, MESITA-6251):
  // set before Home shows, so it never paints the old lens. Home opens
  // fresh on every place.
  const openHome = useCallback(() => {
    setLens("nearby");
    setKind("all");
  }, []);
  // A tap on the lit filter clears it back to All (MESITA-6681), as on the web.
  const selectKind = useCallback((next: Kind) => setKind((now) => (now === next ? "all" : next)), []);
  // Set once the guest picks, so the launch load never overwrites a pick
  // made before storage answered (MESITA-6569).
  const picked = useRef(false);
  const choose = useCallback((next: ActiveLocation) => {
    picked.current = true;
    setLocation(next);
    plain.set(NAME, JSON.stringify(next)).catch(() => undefined);
  }, []);
  // CURRENT LOCATION FOLLOWS THE PHONE: on launch and on each return to the
  // app, a chosen Current location takes the phone's point again. Only when
  // Location is already allowed (never asked here) and the phone moved
  // MOVED_M or more, so a jiggle never re-ranks Home.
  const latest = useRef(location);
  useEffect(() => {
    latest.current = location;
  }, [location]);
  const follow = useEffectEvent(async (from: ActiveLocation | undefined) => {
    if (from?.name !== HERE) return;
    try {
      const { granted } = await Location.getForegroundPermissionsAsync();
      if (!granted) return;
      const { coords } = await findDevice();
      const to = { lat: coords.latitude, lng: coords.longitude };
      // A choice made while the fix was on its way stands.
      if (latest.current !== from) return;
      if (metresBetween(from, to) >= MOVED_M) choose({ ...to, name: HERE });
    } catch {
      // No fix: the last point stays.
    }
  });
  // A migrated pin's guarded upgrade (MESITA-6569): only when Location is
  // already allowed and nothing was chosen since `from` was set.
  const upgradeToHere = useEffectEvent(async (from: ActiveLocation) => {
    try {
      const { granted } = await Location.getForegroundPermissionsAsync();
      if (!granted) return;
      const { coords } = await findDevice();
      if (latest.current !== from) return;
      choose({ lat: coords.latitude, lng: coords.longitude, name: HERE });
    } catch {
      // No fix: Monterrey stays.
    }
  });
  useEffect(() => {
    let live = true;
    plain
      .get(NAME)
      .catch(() => null)
      .then((raw) => {
        if (!live) return;
        const stored = readActiveLocation(raw);
        // THE STORED CHOICE IS CURRENT LOCATION, A SAVED ADDRESS (MESITA-6914) OR A CITY (MESITA-6569,
        // decided with the issue; the rule is migrateStoredChoice in
        // cities.ts). Distrito Tec keeps its point and reads "Monterrey".
        // A saved pin or an old autocomplete pick becomes Monterrey at once,
        // then Current location when Location is already allowed (never
        // asked here); a choice made meanwhile stands.
        // A pick made before storage answered stands, on screen and on disk.
        if (picked.current) return;
        const { now, changed, upgrade } = migrateStoredChoice(withDefaultLocation(stored));
        setLocation(now);
        if (!stored || changed) plain.set(NAME, JSON.stringify(now)).catch(() => undefined);
        if (upgrade) void upgradeToHere(now);
        // Launch: a stored Current location takes the phone's point again.
        else void follow(now);
      });
    return () => {
      live = false;
    };
  }, []);
  useEffect(() => {
    const sub = AppState.addEventListener("change", (s) => {
      if (s === "active") void follow(latest.current);
    });
    return () => sub.remove();
  }, []);
  return <Context value={{ location, choose, lens, selectLens: setLens, openHome, kind, selectKind, mapKind, selectMapKind }}>{children}</Context>;
}

export function useActiveLocation(): Value {
  const value = use(Context);
  if (!value) throw new Error("LocationProvider is missing at the root");
  return value;
}
