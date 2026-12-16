"use client";

// Discovery: ONE page (MESITA-2327). Numbers first (MESITA-4694, Pato:
// "make it cleaner … simpler"): every card shows its numbers, one short line
// of help per field, a status line and Save; anything longer sits in a closed
// "How it works" at the card's foot. Seven cards, in render order (page.tsx):
//
//   Score overlay       Home's score numbers on the photos → `general.showScores`
//   Lanes               the lane rows, each with its batch → `params.recipes`
//   Timing periods      read only, no Save (TimingWeightsBox.tsx)
//   Feeds               how lanes weave, the ads gap, Home's Temperature →
//                       `params.mix`; its Map section's pins and dots → two `map` keys
//   Map                 reload timing → two `map` keys
//   Search bars         the guest bar and the Admin & Business bar, one Save
//   Social              Home › Social's length and order, and the likes ranking → `social`
//   (How ranking works is the FAQs' first questions, MESITA-5280.)
//
// Each card saves only its own slices (BOX_SLICES, pinned by actions.test.ts),
// so two cards can never overwrite each other. Every save carries the stamp
// this page last saw (`DiscoverySaveScope`), so a stale page is refused with
// "Config changed, reload" instead of overwriting a newer save (H-3). The
// scope also reads the config once for every card, shows the page's one
// "Config last saved" line, and asks before an in-app link leaves unsaved
// edits (MESITA-6000).
// Labels follow Pato's names: Half distance, Distance exponent, Stars
// exponent, Google exponent, Premier exponent, Temperature; never "root".
//
// This file is what every card shares: the save scope, the editor, Save, the
// small layout pieces and the lane names. Each card is its own file
// (MESITA-7020): ScoreOverlayBox, LanesBox, TimingWeightsBox, FeedsBox,
// MapDisplayBox, SearchbarsBox, SocialDiscoveryBox.

import { createContext, useContext, useEffect, useId, useState } from "react";
import { Chip, Notice } from "@/components/admin-ui";
import { SaveRow } from "@/components/admin-ui/config";
import { useConfigEditor, type ConfigSeed } from "@/components/admin-ui/use-config-editor";
import { formatShortDate } from "@/lib/format";
import { getDiscoveryConfig, updateDiscoveryConfig } from "./actions";
import { type DiscoveryConfig, type DiscoverySlice, laySlices, type RecipeRow } from "./catalog";

export const same = (a: unknown, b: unknown) => JSON.stringify(a) === JSON.stringify(b);

/** What each card's Save writes (actions.ts `DiscoverySlice`). Exported so
 *  actions.test.ts proves exactly these sets cannot reach each other. */
export const BOX_SLICES = {
  searchbars: ["nameDeep", "nameLocations", "nameIdle", "nameFloor", "popularityRoot", "nameAdmin"],
  lanes: ["lanes"],
  // Feeds saves its Map section's pins and marks too (MESITA-5276; in Lanes'
  // Size column under MESITA-5267).
  feeds: ["feeds", "mapSize"],
  mapDisplay: ["mapDisplay"],
  social: ["social"],
  scoreOverlay: ["scoreOverlay"],
  // Configurations › Memo (memo-config/MemoBoxes.tsx, MESITA-7173).
  memoVoice: ["memoVoice"],
  memoSearch: ["memoSearch"],
} as const satisfies Record<string, readonly DiscoverySlice[]>;

// ── The page's stamp (H-3) ────────────────────────────────────────────────
//
// The `updatedAt` this page last saw, shared by every card: a card's save
// sends it as `expectedUpdatedAt` and a successful save or load moves it, so
// saving one card and then another on the same page never conflicts, while a
// save from another tab since makes the server answer "Config changed,
// reload". The same value feeds the page's one "Config last saved" line
// (MESITA-6000: a per-card copy went stale as soon as another card saved).
//
// A card's save also hands the stored blob to every other card (MESITA-6015):
// each lays its own slices over it, so Feeds shows the batch sizes Lanes just
// saved, never the ones the page opened with.

type Saved = (from: symbol, config: DiscoveryConfig) => void;

type Stamp = {
  get: () => string | null;
  set: (updatedAt: string | null) => void;
  /** One save at a time, so each reads the stamp the one before it wrote. */
  queue: <T>(job: () => Promise<T>) => Promise<T>;
  /** The page's one mount reload (MESITA-6000): every card's editor asks,
   *  the first ask reads the config and the rest share its answer. */
  load: typeof getDiscoveryConfig;
  /** Each card says when it holds unsaved edits, for the leave guard. */
  markDirty: (card: string, dirty: boolean) => void;
  isDirty: () => boolean;
  /** Tell every card what a card's save stored. */
  publish: Saved;
  /** Hear every card's save; the answer stops listening. */
  subscribe: (listener: Saved) => () => void;
};
const PageStamp = createContext<Stamp | null>(null);
const PageSavedAt = createContext<string | null>(null);

const LEAVE_QUESTION = "Leave this page? Unsaved changes on this page will be lost.";

export function DiscoverySaveScope({
  initialUpdatedAt,
  children,
}: {
  initialUpdatedAt: string | null;
  children: React.ReactNode;
}) {
  const [savedAt, setSavedAt] = useState(initialUpdatedAt);
  const [stamp] = useState<Stamp>(() => {
    let seen = initialUpdatedAt;
    let last: Promise<unknown> = Promise.resolve();
    let loading: ReturnType<typeof getDiscoveryConfig> | null = null;
    const dirtyCards = new Set<string>();
    const listeners = new Set<Saved>();
    return {
      get: () => seen,
      set: (updatedAt) => {
        seen = updatedAt;
        setSavedAt(updatedAt);
      },
      queue: (job) => {
        const next = last.then(job);
        last = next.catch(() => undefined);
        return next;
      },
      load: () => (loading ??= getDiscoveryConfig()),
      markDirty: (card, dirty) => {
        if (dirty) dirtyCards.add(card);
        else dirtyCards.delete(card);
      },
      isDirty: () => dirtyCards.size > 0,
      publish: (from, config) => {
        for (const listener of listeners) listener(from, config);
      },
      subscribe: (listener) => {
        listeners.add(listener);
        return () => {
          listeners.delete(listener);
        };
      },
    };
  });
  useLeaveGuard(stamp);
  return (
    <PageStamp.Provider value={stamp}>
      <PageSavedAt.Provider value={savedAt}>{children}</PageSavedAt.Provider>
    </PageStamp.Provider>
  );
}

/** The page's one "Config last saved" line, under the jump row (MESITA-6000).
 *  Every card saves into the same config, so one stamp says when it last
 *  changed; it moves on every card's save. */
export function ConfigLastSaved() {
  const savedAt = useContext(PageSavedAt);
  return savedAt ? <p className="text-muted-foreground type-meta">Config last saved {formatShortDate(savedAt)}</p> : null;
}

/** While any card has unsaved edits, an in-app link that leaves the page (the
 *  sidebar, a deep link) asks first (MESITA-6000). A document capture
 *  listener runs before Next's Link handler, and a cancelled click never
 *  reaches it. A jump on this page (the jump row's #anchors) and a click that
 *  opens a new tab pass. Closing or reloading the tab is each card's
 *  `beforeunload` (useUnsavedGuard); the browser's own Back is not caught. */
function useLeaveGuard(stamp: Stamp) {
  useEffect(() => {
    const onClick = (e: MouseEvent) => {
      if (!stamp.isDirty() || e.defaultPrevented) return;
      if (e.button !== 0 || e.metaKey || e.ctrlKey || e.shiftKey || e.altKey) return;
      const a = e.target instanceof Element ? e.target.closest("a[href]") : null;
      if (!(a instanceof HTMLAnchorElement) || a.hasAttribute("download")) return;
      if (a.target && a.target !== "_self") return;
      const to = new URL(a.href, location.href);
      if (to.origin === location.origin && to.pathname === location.pathname && to.search === location.search) return;
      if (window.confirm(LEAVE_QUESTION)) return;
      e.preventDefault();
      e.stopPropagation();
    };
    document.addEventListener("click", onClick, true);
    return () => document.removeEventListener("click", onClick, true);
  }, [stamp]);
}

export function useDiscoveryEditor(seed: ConfigSeed<DiscoveryConfig>, slices: readonly DiscoverySlice[]) {
  const stamp = useContext(PageStamp);
  const [self] = useState(() => Symbol("discovery-card"));
  const editor = useConfigEditor({
    ...seed,
    load: stamp ? stamp.load : getDiscoveryConfig,
    onLoaded: (r) => {
      stamp?.set(r.updatedAt);
    },
  });
  const { setCfg } = editor;
  // Another card saved: take what it stored, keep this card's own slices as
  // edited. This card's dirty check reads only its own slices, so it stays
  // as it was.
  useEffect(() => {
    if (!stamp) return;
    return stamp.subscribe((from, stored) => {
      if (from !== self) setCfg((c) => laySlices(stored, c, slices));
    });
    // eslint-disable-next-line react-hooks/exhaustive-deps -- one listener per card
  }, [stamp, self]);
  return { ...editor, stamp, self, slices };
}

type Editor = ReturnType<typeof useDiscoveryEditor>;

/** Save and its states (unsaved · saving · saved · save failed); when the
 *  config was last saved is the page's one line (ConfigLastSaved). A refused save ("Config changed, reload", "Saved by an older
 *  server, retry") shows here and keeps the edits. */
export function Save({ editor, dirty }: { editor: Editor; dirty: boolean }) {
  const { pending, ok, loadBlocked, error, updatedAt, saveWith, stamp, self, slices, saved } = editor;
  const save = () =>
    saveWith((c) => {
      const write = async () => {
        const r = await updateDiscoveryConfig(c, [...slices], stamp ? stamp.get() : updatedAt, saved);
        if (r.ok) {
          stamp?.set(r.updatedAt);
          stamp?.publish(self, r.config);
        }
        return r;
      };
      return stamp ? stamp.queue(write) : write();
    });
  useUnsavedGuard(dirty);
  const card = useId();
  useEffect(() => {
    stamp?.markDirty(card, dirty);
    return () => stamp?.markDirty(card, false);
  }, [stamp, card, dirty]);
  // The card's foot (MESITA-5711): a hairline, then what went wrong, Save, and
  // one status line under it. A failed load says so here too: Save stays off
  // and the numbers above are the defaults, never the live ones (MESITA-737).
  return (
    <div className="border-border mt-6 border-t">
      {error ? (
        <Notice tone="error" className="mt-4">
          {loadBlocked ? (
            <>
              The live numbers did not load: {error}
              <span className="block font-normal">
                The numbers shown are the defaults. Save stays off until a reload reads the live ones.
              </span>
            </>
          ) : (
            error
          )}
        </Notice>
      ) : null}
      <SaveRow
        pending={pending}
        dirty={dirty}
        ok={ok && !dirty}
        onClick={save}
        loadError={loadBlocked ? error : null}
      />
      {/* Unsaved edits say so; when the config was last saved is the page's
          one line (ConfigLastSaved), never a per-card copy (MESITA-6000). */}
      {dirty && !pending ? <p className="text-muted-foreground mt-2 type-meta">Unsaved changes</p> : null}
    </div>
  );
}

/** While a card has unsaved edits, the browser asks before the page is closed
 *  or reloaded (MESITA-4694): the jump row makes it easy to leave an edited
 *  card behind. Leaving by an in-app link is the scope's useLeaveGuard. */
function useUnsavedGuard(dirty: boolean) {
  useEffect(() => {
    if (!dirty) return;
    const ask = (e: BeforeUnloadEvent) => e.preventDefault();
    window.addEventListener("beforeunload", ask);
    return () => window.removeEventListener("beforeunload", ask);
  }, [dirty]);
}

/** The card's `right` slot: "Unsaved" beside the title while it has edits, so
 *  it shows from the top of the card and when jumped to. Warning: it asks for
 *  attention, a Save (docs/design/design-map-web-admin.md chip tones, MESITA-5711). */
export const unsaved = (dirty: boolean) => (dirty ? <Chip tone="warning">Unsaved</Chip> : undefined);

export function Group({ title, children }: { title: string; children: React.ReactNode }) {
  return (
    <div className="flex flex-col gap-3">
      <p className="text-muted-foreground type-eyebrow">{title}</p>
      {children}
    </div>
  );
}

export const Meta = ({ children }: { children: React.ReactNode }) => (
  <p className="text-muted-foreground type-meta">{children}</p>
);

// ── The recipe arithmetic (M1, MESITA-4454) ───────────────────────────────
// Mirrors proximityFromDistance in _shared/discovery/pipeline-signals.ts; the helper lines under each row are computed
// from that row's own numbers.

/** Proximity at d km: 1 ÷ (1 + (d ÷ Half distance)^Distance exponent). */
export function proximityAt(d: number, halfKm: number, exp: number): number {
  return 1 / (1 + Math.pow(d / halfKm, exp));
}

export const fmtProx = (p: number) => (p >= 0.01 ? p.toFixed(2) : p.toPrecision(1));

/** The Lanes table (MESITA-5202, Pato 2026-11-29: "Nearby Organic, Nearby
 *  Inorganic, Popular Organic, Popular Inorganic, Map Organic, Map
 *  Inorganic, Paypage Inorganic"): an Organic and an Inorganic lane per
 *  feed, then the Pay page's one list (Prepay and Pay Bill, MESITA-5172).
 *  Names only: the stored keys keep `Premier` (a renamed key resets live
 *  config). The first column is the lane. */
export const EVERY_LANE_ROW: readonly { row: RecipeRow; name: string; group: string }[] = [
  // HOME'S ONE LIST (Pato, 2026-12-14, MESITA-6958): Places, for a point.
  { row: "places", name: "Places Organic", group: "Organic" },
  { row: "placesPremier", name: "Places Inorganic", group: "Inorganic" },
  { row: "nearby", name: "Nearby Organic", group: "Organic" },
  { row: "nearbyPremier", name: "Nearby Inorganic", group: "Inorganic" },
  { row: "popular", name: "Popular Organic", group: "Organic" },
  { row: "popularPremier", name: "Popular Inorganic", group: "Inorganic" },
  // MAP AND CITY (Pato, 2026-12-14, MESITA-6912): the same two lanes rank a
  // picked city's circle on Home, the Map and Search. Labels only: the keys
  // stay `map` and `mapPremier`.
  { row: "map", name: "Map and City Organic", group: "Organic" },
  { row: "mapPremier", name: "Map and City Inorganic", group: "Inorganic" },
  // Two pages, two lanes (Pato, 2026-11-30, MESITA-5312: "Buy Credits and
  // Pay Bill pages. two different pages there. not one"). `pay` keeps its key.
  { row: "credits", name: "Buy Credits Inorganic", group: "Inorganic" },
  { row: "pay", name: "Pay Bill Inorganic", group: "Inorganic" },
];

/** A lane's display name, for Feeds' rows and legend. */
export const laneName = (row: string) => EVERY_LANE_ROW.find((l) => l.row === row)?.name ?? row;

/** A value the server forces: plain muted text, never an input (C1, L-1). */
export const Fixed = ({ children }: { children: React.ReactNode }) => (
  <span className="text-muted-foreground">{children}</span>
);
