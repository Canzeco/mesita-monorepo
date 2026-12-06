import * as Location from "expo-location";
import { createContext, use, useCallback, useEffect, useEffectEvent, useRef, useState, type ReactNode } from "react";
import { AppState } from "react-native";

import { plain } from "@/lib/storage";

import { findDevice, HERE, metresBetween } from "./device";
import { type ChipKey, type Lens, type RankLens } from "./families";
import { readActiveLocation, withDefaultLocation, type ActiveLocation } from "./model";

const NAME = "mesita.location";
/** How far the phone moves before Current location takes its new point. */
const MOVED_M = 100;

type Value = {
  /** Undefined until the device's storage has answered. */
  location: ActiveLocation | null | undefined;
  choose: (location: ActiveLocation) => void;
  /** Home's top bar: Nearby at first (MESITA-5176). */
  lens: Lens;
  selectLens: (lens: Lens) => void;
  /** Rolls Home's lens again, every family (MESITA-5436): the bar's Home
   *  tapped from another tab lands straight on the roll. */
  rollLens: () => void;
  /** The last ranked lens: a family tapped on Social goes back to it. */
  rankLens: RankLens;
  /** Home's family row (All or a family); the Categories window writes it
   *  too. Switching the lens keeps it. */
  chip: ChipKey;
  selectChip: (chip: ChipKey) => void;
  /** Search keeps its own chip (the web's map filters), Popular at first. */
  mapChip: ChipKey;
  selectMapChip: (chip: ChipKey) => void;
};

const Context = createContext<Value | null>(null);

/** Home's choices, provided at the root: Home reads them, the Location and
 *  Categories windows write them. */
/** Home's first lens: Nearby 50%, Popular 25%, Social 25% (MESITA-5345). */
function openingLens(): Lens {
  const roll = Math.random();
  return roll < 0.5 ? "nearby" : roll < 0.75 ? "popular" : "social";
}

export function LocationProvider({ children }: { children: ReactNode }) {
  const [location, setLocation] = useState<ActiveLocation | null | undefined>(undefined);
  // HOME OPENS ON A ROLL (MESITA-5345, the web's): Nearby half the time,
  // Popular a quarter, Social a quarter. Social keeps Nearby as its ranked lens.
  const [first] = useState(openingLens);
  const [lens, setLens] = useState<Lens>(first);
  const [rankLens, setRankLens] = useState<RankLens>(first === "social" ? "nearby" : first);
  const [chip, setChip] = useState<ChipKey>("all");
  const [mapChip, selectMapChip] = useState<ChipKey>("all");
  const selectLens = useCallback((next: Lens) => {
    setLens(next);
    if (next !== "social") setRankLens(next);
  }, []);
  // GO HOME ROLLS FIRST (Pato, 2026-12-02, MESITA-5436, the web's
  // rollHomePath): set before Home shows, so it never paints the old lens.
  // The web's Home opens fresh on every family, so this does too.
  const rollLens = useCallback(() => {
    const next = openingLens();
    setLens(next);
    setRankLens(next === "social" ? "nearby" : next);
    setChip("all");
  }, []);
  // A family leaves Social for the last ranked lens: the feed has no
  // families, so the tap would show nothing otherwise.
  const selectChip = useCallback(
    (next: ChipKey) => {
      setChip(next);
      setLens((now) => (now === "social" ? rankLens : now));
    },
    [rankLens],
  );
  const choose = useCallback((next: ActiveLocation) => {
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
  const follow = useEffectEvent(async (from: ActiveLocation | null | undefined) => {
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
  useEffect(() => {
    let live = true;
    plain
      .get(NAME)
      .catch(() => null)
      .then((raw) => {
        if (!live) return;
        const stored = readActiveLocation(raw);
        const next = withDefaultLocation(stored);
        setLocation((chosen) => (chosen === undefined ? next : chosen));
        if (!stored) plain.set(NAME, JSON.stringify(next)).catch(() => undefined);
        // Launch: a stored Current location takes the phone's point again.
        void follow(stored);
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
  return <Context value={{ location, choose, lens, selectLens, rollLens, rankLens, chip, selectChip, mapChip, selectMapChip }}>{children}</Context>;
}

export function useActiveLocation(): Value {
  const value = use(Context);
  if (!value) throw new Error("LocationProvider is missing at the root");
  return value;
}
