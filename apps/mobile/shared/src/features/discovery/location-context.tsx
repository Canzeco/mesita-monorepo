import * as Location from "expo-location";
import { createContext, use, useCallback, useEffect, useEffectEvent, useRef, useState, type ReactNode } from "react";
import { AppState } from "react-native";

import { plain } from "@/lib/storage";

import { migrateStoredChoice } from "./cities";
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
  /** Puts Home back on Nearby, every family (MESITA-6251): the bar's Home
   *  always lands there. */
  openHome: () => void;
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
export function LocationProvider({ children }: { children: ReactNode }) {
  const [location, setLocation] = useState<ActiveLocation | null | undefined>(undefined);
  // HOME ALWAYS OPENS ON NEARBY (Pato, 2026-12-06, MESITA-6251, the web's
  // homePath). It rolled Nearby 50%, Popular 25%, Social 25% until then.
  const [lens, setLens] = useState<Lens>("nearby");
  const [rankLens, setRankLens] = useState<RankLens>("nearby");
  const [chip, setChip] = useState<ChipKey>("all");
  const [mapChip, setMapChip] = useState<ChipKey>("all");
  const selectMapChip = useCallback((next: ChipKey) => setMapChip((now) => (now === next ? "all" : next)), []);
  const selectLens = useCallback((next: Lens) => {
    setLens(next);
    if (next !== "social") setRankLens(next);
  }, []);
  // GO HOME RESETS FIRST (MESITA-5436, MESITA-6251, the deleted web guest app's homePath):
  // set before Home shows, so it never paints the old lens. The web's Home
  // opens fresh on every family, so this does too.
  const openHome = useCallback(() => {
    setLens("nearby");
    setRankLens("nearby");
    setChip("all");
  }, []);
  // A family leaves Social for the last ranked lens: the feed has no
  // families, so the tap would show nothing otherwise.
  const selectChip = useCallback(
    (next: ChipKey) => {
      // A tap on the lit family clears it back to All (MESITA-6681, the
      // web's selectFamily).
      setChip((now) => (now === next ? "all" : next));
      setLens((now) => (now === "social" ? rankLens : now));
    },
    [rankLens],
  );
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
  return <Context value={{ location, choose, lens, selectLens, openHome, rankLens, chip, selectChip, mapChip, selectMapChip }}>{children}</Context>;
}

export function useActiveLocation(): Value {
  const value = use(Context);
  if (!value) throw new Error("LocationProvider is missing at the root");
  return value;
}
