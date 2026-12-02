import { createContext, use, useCallback, useEffect, useState, type ReactNode } from "react";

import { plain } from "@/lib/storage";

import { questionOf, type ChipKey, type Lens, type Question, type RankLens } from "./families";
import { readActiveLocation, withDefaultLocation, type ActiveLocation } from "./model";

const NAME = "mesita.location";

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
  /** Home's family row (All, Saved or a family); the Categories window
   *  writes it too. Switching the lens keeps it. */
  chip: ChipKey;
  selectChip: (chip: ChipKey) => void;
  /** The last question that asked for a rank (not Saved, not Social):
   *  Saved's rows follow its score switch, as the web's poolChip. */
  pool: Question;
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
  const [poolChip, setPoolChip] = useState<ChipKey>("all");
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
    setPoolChip("all");
  }, []);
  // A family (or Saved) leaves Social for the last ranked lens: the feed
  // has no families, so the tap would show nothing otherwise.
  const selectChip = useCallback(
    (next: ChipKey) => {
      setChip(next);
      setLens((now) => (now === "social" ? rankLens : now));
      if (next !== "saved") setPoolChip(next);
    },
    [rankLens],
  );
  const pool = questionOf(rankLens, poolChip);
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
      });
    return () => {
      live = false;
    };
  }, []);
  const choose = useCallback((next: ActiveLocation) => {
    setLocation(next);
    plain.set(NAME, JSON.stringify(next)).catch(() => undefined);
  }, []);
  return <Context value={{ location, choose, lens, selectLens, rollLens, rankLens, chip, selectChip, pool, mapChip, selectMapChip }}>{children}</Context>;
}

export function useActiveLocation(): Value {
  const value = use(Context);
  if (!value) throw new Error("LocationProvider is missing at the root");
  return value;
}
