"use client";

// Discovery: ONE page (MESITA-2327). Numbers first since MESITA-4694 (Pato:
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
//   (How ranking works is the FAQs' first questions since MESITA-5280.)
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

import { createContext, useContext, useEffect, useId, useState } from "react";
import { Gauge, LayoutGrid, MapPin, Search, Shuffle, Users } from "lucide-react";
import {
  Chip,
  Collapsible,
  NumberCell,
  NumberField,
  Notice,
  SectionCard,
  SwitchRow,
  Table,
  TBody,
  Td,
  Th,
  THead,
  Tr,
} from "@/components/admin-ui";
import { SaveRow } from "@/components/admin-ui/config";
import { cn } from "@/components/admin-ui/cn";
import { useConfigEditor, type ConfigSeed } from "@/components/admin-ui/use-config-editor";
import { formatShortDate } from "@/lib/format";
import { getDiscoveryConfig, updateDiscoveryConfig } from "./actions";
import {
  isOrganicRow,
  isPremierRow,
  isPaymentRow,
  PAYMENT_ROW_FIELDS,
  LANE_KEYS,
  RECIPE_ROWS,
  offersOpen,
  MAP_DOTS_SHOWN_MAX,
  SOCIAL_LATEST_EVENTS_MAX,
  SOCIAL_LATEST_EVENTS_MIN,
  SOCIAL_LIKES_BOUNDS,
  SOCIAL_LIKES_LABELS,
  type SocialLikesKey,
  SOCIAL_FEED_BOUNDS,
  SOCIAL_FEED_KEYS,
  SOCIAL_FEED_LABELS,
  type SocialConfig,
  type SocialFeedKey,
  MAP_DOTS_SHOWN_MIN,
  MAP_PLACES_SHOWN_MAX,
  MAP_PLACES_SHOWN_MIN,
  MAP_RELOAD_IDLE_SEC_MAX,
  MAP_RELOAD_IDLE_SEC_MIN,
  MAP_RELOAD_MIN_VIEWPORT_PCT_MAX,
  MAP_RELOAD_MIN_VIEWPORT_PCT_MIN,
  MIX_BOUNDS,
  NAME_ADMIN_TEXT_MAX,
  NAME_IDLE_SEC_MAX,
  NAME_IDLE_SEC_MIN,
  NAME_LANE_COUNT_MAX,
  NAME_POPULARITY_FLOOR_MAX,
  NAME_POPULARITY_FLOOR_MIN,
  POPULARITY_ROOT_MAX,
  POPULARITY_ROOT_MIN,
  RECIPE_BOUNDS,
  type DiscoveryConfig,
  type DiscoverySlice,
  laySlices,
  type RankMode,
  type Recipe,
  type RecipeRow,
} from "./catalog";
import { HowItWorks } from "./PipelineBox";
import { FEED_KEYS, FEEDS, type FeedKey, isIdleLane, LIVE_FEED_KEYS, perWeave, splitBatch } from "./discovery-feeds";

const same = (a: unknown, b: unknown) => JSON.stringify(a) === JSON.stringify(b);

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
} as const satisfies Record<string, readonly DiscoverySlice[]>;

/** "12×", "1,250×", "≈9.8M×": a ratio, readable at any size. */
function timesFmt(x: number): string {
  if (!Number.isFinite(x) || x < 0) return "—";
  if (x >= 1_000_000) {
    return `≈${new Intl.NumberFormat("en-US", { notation: "compact", maximumFractionDigits: 1 }).format(x)}×`;
  }
  return `${Math.round(x).toLocaleString("en-US")}×`;
}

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

const LEAVE_QUESTION = "Leave Discovery? Unsaved changes on this page will be lost.";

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

function useDiscoveryEditor(seed: ConfigSeed<DiscoveryConfig>, slices: readonly DiscoverySlice[]) {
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
function Save({ editor, dirty }: { editor: Editor; dirty: boolean }) {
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
const unsaved = (dirty: boolean) => (dirty ? <Chip tone="warning">Unsaved</Chip> : undefined);

function Group({ title, children }: { title: string; children: React.ReactNode }) {
  return (
    <div className="flex flex-col gap-3">
      <p className="text-muted-foreground type-eyebrow">{title}</p>
      {children}
    </div>
  );
}

const Meta = ({ children }: { children: React.ReactNode }) => (
  <p className="text-muted-foreground type-meta">{children}</p>
);

// ── The recipe arithmetic (M1, MESITA-4454) ───────────────────────────────
// Mirrors proximityFromDistance in _shared/discovery/pipeline-signals.ts; the helper lines under each row are computed
// from that row's own numbers.

/** Proximity at d km: 1 ÷ (1 + (d ÷ Half distance)^Distance exponent). */
function proximityAt(d: number, halfKm: number, exp: number): number {
  return 1 / (1 + Math.pow(d / halfKm, exp));
}

const fmtProx = (p: number) => (p >= 0.01 ? p.toFixed(2) : p.toPrecision(1));
/** A multiplier that can be large (MESITA-6911: up to 4^10): whole, with separators. */
const fmtTimes = (x: number) => (x >= 100 ? Math.round(x).toLocaleString("en-US") : String(Number(x.toFixed(2))));

/** The Lanes table (MESITA-5202, Pato 2026-11-29: "Nearby Organic, Nearby
 *  Inorganic, Popular Organic, Popular Inorganic, Map Organic, Map
 *  Inorganic, Paypage Inorganic"): an Organic and an Inorganic lane per
 *  feed, then the Pay page's one list (Prepay and Pay Bill, MESITA-5172).
 *  Names only: the stored keys keep `Premier` (a renamed key resets live
 *  config). The first column is the lane. */
const EVERY_LANE_ROW: readonly { row: RecipeRow; name: string; group: string }[] = [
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

/** The rows the table shows: a lane no live feed reads is left out
 *  (MESITA-6958: Nearby and Popular while Home is one list). Its stored
 *  numbers are untouched, and every save sends them back as they were. */
const LANE_ROWS = EVERY_LANE_ROW.filter((l) => !isIdleLane(l.row));

/** The feeds that read a lane, for the note under its name. */
const feedsReading = (row: RecipeRow) =>
  LIVE_FEED_KEYS.filter((k) => FEEDS[k].organic.includes(row) || FEEDS[k].inorganic === row).map((k) => FEEDS[k].name);

/** Under the name: organic or inorganic, and the feeds that read it. */
function laneNote(row: RecipeRow, group: string): string {
  const feeds = feedsReading(row);
  const parts = [group];
  if (isPremierRow(row)) parts.push("every place, Premier first");
  // MESITA-6911: the two payment pages, each its own list.
  if (isPaymentRow(row)) parts.push(row === "credits" ? "Buy Credits page" : "Pay Bill page", "your credit first");
  if (feeds.length > 0) parts.push(feeds.join(", "));
  // A picked city ranks with the Map's lanes too (MESITA-6912).
  if (row === "map" || row === "mapPremier") parts.push("a picked city");
  return parts.join(" · ");
}

/** MESITA-6911: what a payment lane reads. Google, Stars, Foursquare and
 *  Timing play no part there, so their cells are a dash. */
const paymentLaneReads = (key: LaneKey) => (PAYMENT_ROW_FIELDS as readonly string[]).includes(key);

// 2 ─ Lanes ────────────────────────────────────────────────────────────────
//
// One table (MESITA-4463, Pato: "make ranking view a table"; design review
// 2026-11-19: 1A Effect column, 2A mode group rows, 3A kit NumberCell, 4A the
// Row column pinned and the rest scrolling inside the card on a phone).
// Split from the batches by MESITA-5151 (Pato: "Lanes (this is each
// independent lane how it works) · Feeds (lanes are built of lanes, then
// they mix)"): this box holds the numbers in each lane's score; the Feeds
// box holds how lanes are woven.

type LaneKey = "batch" | "halfKm" | "distanceExp" | "timingExp" | "googleExp" | "starsExp" | "foursquareExponent" | "premierExp" | "offersExp";

const LANE_COLUMNS: readonly { key: LaneKey; label: string }[] = [
  // First (MESITA-5262): the places a lane gives each round.
  { key: "batch", label: "Batch size" },
  { key: "halfKm", label: "Half distance (km)" },
  { key: "distanceExp", label: "Distance exponent" },
  { key: "timingExp", label: "Timing exponent" },
  { key: "googleExp", label: "Google exponent" },
  // MESITA-6911: a parameter of Google (stars^this × reviews, inside Google),
  // so it sits right after it. The stored key stays `starsExp`.
  { key: "starsExp", label: "Google Stars exponent" },
  { key: "foursquareExponent", label: "Foursquare exponent" },
  { key: "premierExp", label: "Premier exponent" },
  // Shown as Payments; the stored key stays `offersExp` (renaming it resets live config).
  { key: "offersExp", label: "Payments exponent" },
];

/** A lane only the Map reads: its distance numbers are never scored. */
const onMapOnly = (row: RecipeRow) =>
  FEED_KEYS.every((k) => k === "map" || (!FEEDS[k].organic.includes(row) && FEEDS[k].inorganic !== row)) &&
  (FEEDS.map.organic.includes(row) || FEEDS.map.inorganic === row);

/** What the row's numbers do, computed from the row as edited (1A). */
function recipeEffect(row: RecipeRow, recipe: Recipe): string {
  const h = recipe.halfKm;
  const e = recipe.distanceExp;
  // MESITA-6911: Payments = (1 + points) ^ exponent, points 0 to 3 (Small,
  // Big, Bids); a place that sells nothing is × 1.
  if (isPaymentRow(row)) {
    const sells = (points: number) => fmtTimes(Math.pow(1 + points, recipe.offersExp));
    return `½ at ${h} km · 2 km ${fmtProx(proximityAt(2, h, e))} · sells 1 ×${sells(1)} · sells 3 ×${sells(3)}`;
  }
  // MESITA-5421: measured on the live places, a typical place open now reads
  // Rush now about 1.3 (five periods, MESITA-6217) and one closed for now about 0.7.
  const t = recipe.timingExp > 0
    ? ` · open now (1.3) ×${fmtProx(Math.pow(1.3, recipe.timingExp))} · closed now (0.7) ×${fmtProx(Math.pow(0.7, recipe.timingExp))}`
    : "";
  if (onMapOnly(row)) return `No distance on the Map${t}`;
  return `½ at ${h} km · 2 km ${fmtProx(proximityAt(2, h, e))}${t}`;
}

/** A value the server forces: plain muted text, never an input (C1, L-1). */
const Fixed = ({ children }: { children: React.ReactNode }) => (
  <span className="text-muted-foreground">{children}</span>
);

/** Lanes is unsaved when a recipe key differs (MESITA-5151). */
const lanesDirty = (a: DiscoveryConfig, b: DiscoveryConfig) =>
  RECIPE_ROWS.some((row) => LANE_KEYS.some((k) => a.params.recipes[row][k] !== b.params.recipes[row][k]));

/** The `map` keys Feeds' Map section edits (MESITA-5276). */
const MAP_SIZE = ["placesShown", "dotsShown"] as const;

/** The Map feed's pins and marks in words, under Feeds' Map section
 *  (MESITA-5276). */
function mapSizeHint(cfg: DiscoveryConfig): string {
  const pins = cfg.map.placesShown;
  const marks = cfg.map.dotsShown;
  const w = feedWeave(cfg, "map");
  const per = w === null ? null : pins / w.total;
  const weaves = per === null ? "" : ` = ${Number.isInteger(per) ? per : per.toFixed(1)} ${per === 1 ? "weave" : "weaves"}`;
  const dots = marks <= pins ? "no dots" : `then ${marks - pins} dots`;
  return `The Map feed: ${pins} pins${weaves}, ${dots}.`;
}

export function LanesBox(seed: ConfigSeed<DiscoveryConfig>) {
  const editor = useDiscoveryEditor(seed, BOX_SLICES.lanes);
  const { cfg, setCfg, saved, setOk, pending, loadBlocked } = editor;
  const off = pending || loadBlocked;
  const patch = (row: RecipeRow, p: Partial<Recipe>) => {
    setOk(false);
    setCfg((c) => ({
      ...c,
      params: { ...c.params, recipes: { ...c.params.recipes, [row]: { ...c.params.recipes[row], ...p } } },
    }));
  };
  const dirty = lanesDirty(cfg, saved);
  const cell = (row: RecipeRow, rowName: string, key: LaneKey, label: string) => {
    const recipe = cfg.params.recipes[row];
    if (isOrganicRow(row) && key === "premierExp") return <Fixed>0</Fixed>;
    if (onMapOnly(row) && (key === "halfKm" || key === "distanceExp")) return <Fixed>—</Fixed>;
    if (!offersOpen(row) && key === "offersExp") return <Fixed>0</Fixed>;
    // MESITA-6911: Buy Credits and Pay Bill score Premier × Payments ×
    // Proximity; every other number is the table's, so none is shown.
    if (isPaymentRow(row) && !paymentLaneReads(key)) return <Fixed>—</Fixed>;
    return (
      <NumberCell
        ariaLabel={`${rowName}, ${label}`}
        value={recipe[key]}
        min={RECIPE_BOUNDS[key].min}
        max={RECIPE_BOUNDS[key].max}
        decimals={key !== "batch"}
        disabled={off}
        onChange={(v) => patch(row, { [key]: v })}
        className="ml-auto"
      />
    );
  };
  return (
    <SectionCard
      id="s-lanes"
      icon={<LayoutGrid />}
      title="Lanes"
      subtitle="Each lane on its own: the numbers in its score."
      right={unsaved(dirty)}
      className="scroll-mt-20"
    >
      <div className="mt-4 flex flex-col gap-3">
        <code className="bg-muted w-fit max-w-full rounded-md px-2 py-1 text-xs break-words whitespace-normal">
          Score = Premier × Google × Foursquare × Payments × Timing × Proximity
        </code>
        <code className="bg-muted w-fit max-w-full rounded-md px-2 py-1 text-xs break-words whitespace-normal">
          Google = ((1 − w) × stars ^ Google Stars exponent × reviews + w × growth) ^ Google exponent
        </code>
        <code className="bg-muted w-fit max-w-full rounded-md px-2 py-1 text-xs break-words whitespace-normal">
          Buy Credits and Pay Bill: Score = Premier × Payments × Proximity
        </code>
        <Table>
          <THead>
            <Tr>
              <Th sticky>Lane</Th>
              {LANE_COLUMNS.map(({ key, label }) => (
                <Th key={key} numeric className="align-bottom whitespace-normal">
                  <span className="block">{label}</span>
                  <span className="text-muted-foreground type-meta block font-normal tabular-nums">
                    {RECIPE_BOUNDS[key].min}–{RECIPE_BOUNDS[key].max}
                  </span>
                </Th>
              ))}
              <Th className="align-bottom">Effect</Th>
            </Tr>
          </THead>
          <TBody>
            {LANE_ROWS.map(({ row, name, group }) => (
              <Tr key={row}>
                <Td sticky className="min-w-36 font-medium">
                  {name}
                  <span className="text-muted-foreground type-meta block font-normal">
                    {laneNote(row, group)}
                  </span>
                </Td>
                {LANE_COLUMNS.map(({ key, label }) => (
                  <Td key={key} numeric>
                    {cell(row, name, key, label)}
                  </Td>
                ))}
                <Td className="text-muted-foreground type-meta min-w-48 whitespace-normal">
                  {recipeEffect(row, cfg.params.recipes[row])}
                </Td>
              </Tr>
            ))}
          </TBody>
        </Table>
      </div>
      <Save editor={editor} dirty={dirty} />
      <Collapsible summary="How it works">
        <div className="flex flex-col gap-3">
        <Meta>
          A lane is one ranked list: the numbers below decide each place&apos;s score in it. How lanes
          are woven into what a guest sees is the Feeds box. Buy Credits and Pay Bill list the places
          where the guest already holds credit first, then order the rest by Premier × Payments ×
          Proximity: they read Half distance, Distance exponent, Premier exponent and Payments
          exponent, and nothing else. They start at ½ at 0.5 km, Distance exponent 5, Premier exponent 0 (no
          effect) and Payments exponent 10. At 10 a place that sells all three scores about 1,000,000 against 1
          for one that sells nothing (one thing: about 1,000), so these lists are in effect ordered by how much a
          place sells first, then by distance. Half distance{" "}
          {RECIPE_BOUNDS.halfKm.min}–{RECIPE_BOUNDS.halfKm.max} km and Distance exponent{" "}
          {RECIPE_BOUNDS.distanceExp.min}–{RECIPE_BOUNDS.distanceExp.max} are left out on the Map: the
          visible circle decides who is on it, never the order. Google exponent{" "}
          {RECIPE_BOUNDS.googleExp.min}–{RECIPE_BOUNDS.googleExp.max}. Google Stars exponent{" "}
          {RECIPE_BOUNDS.starsExp.min}–{RECIPE_BOUNDS.starsExp.max}: the power of stars inside Google, so Google&apos;s base
          is stars ^ this × reviews, and the Google exponent then raises that again. 2 means 5 stars weigh 25 and 4
          stars 16; 0 leaves stars out. Recent growth is scaled the same way. Foursquare exponent{" "}
          {RECIPE_BOUNDS.foursquareExponent.min}–{RECIPE_BOUNDS.foursquareExponent.max}: × (1 + Foursquare raw
          score ^ this), so at most 2×; a place with no Foursquare score gets 1×.
          Premier exponent {RECIPE_BOUNDS.premierExp.min}–{RECIPE_BOUNDS.premierExp.max}: the plan (no plan 1,
          Pro 2, Max 3) to this power, so 2 reads 1 · 4 · 9. Organic lanes stay at 0. Payments exponent {RECIPE_BOUNDS.offersExp.min}–{RECIPE_BOUNDS.offersExp.max}:
          Payments = (1 + payment points) ^ this. A place earns one point for each thing it sells: the Small
          voucher, the Big voucher, Bids; so 0 to 3, and a place that sells nothing is × 1. Home and Map stay
          at 0; Buy Credits and Pay Bill edit it. Timing exponent{" "}
          {RECIPE_BOUNDS.timingExp.min}–{RECIPE_BOUNDS.timingExp.max}: Timing = Rush now ^ this. Rush now is
          the average of the five periods in the Timing periods box, read from this hour on the place&apos;s own clock:
          open now, then its Rush over the next 1, 16, 81 and 256 hours. Every place has 1,680 Rush units a week,
          all on its open hours, spread by its Visiting hours (evenly with no table), and an average hour reads 1. No
          hours reads as closed. 0 is off. Effect: where Proximity is ½, its value at 2 km, what a typical place open
          now (Rush now 1.3) gets and what one closed for now (0.7) keeps. Rush now 1 is × 1. On Buy Credits and
          Pay Bill: what a place that sells one thing, and one that sells all three, is multiplied by.
        </Meta>
        </div>
      </Collapsible>
    </SectionCard>
  );
}

// 3 ─ Feeds ────────────────────────────────────────────────────────────────
//
// What a guest sees (MESITA-5151, MESITA-5162). One card since MESITA-5172
// (Pato: "make a better design for this stupid feed"): one line of shared
// numbers (each lane's places per round, the places between ads), then a row
// per feed with a strip of its first screen, lane by lane, ads in red. The
// rows come from the one feed definition the Edge Functions weave from
// (discovery-feeds.ts, pinned by discovery-surface.contract.test.ts). Pay and
// Prepay are not feeds: nothing weaves them.

const laneName = (row: string) => EVERY_LANE_ROW.find((l) => l.row === row)?.name ?? row;
const NO_ADS = "no ads: the gap between ads is bigger than a round's places";

/** Feeds is unsaved only when `params.mix` differs (MESITA-5151); the
 *  batches moved to Lanes (MESITA-5262). */
const feedsDirty = (a: DiscoveryConfig, b: DiscoveryConfig) =>
  !same(a.params.mix, b.params.mix) || MAP_SIZE.some((k) => a.map[k] !== b.map[k]);

/** One feed's full weave from a config: organic, inorganic and total. Each
 *  organic lane gives its batch split by the feed's organic lane count. */
function feedWeave(cfg: DiscoveryConfig, key: FeedKey) {
  const f = FEEDS[key];
  const batch = (row: string) => cfg.params.recipes[row as RecipeRow]?.batch ?? Number.NaN;
  const organic = f.organic.reduce((n, row) => n + splitBatch(batch(row), f.organic.length), 0);
  if (f.organic.some((row) => !Number.isFinite(batch(row)))) return null;
  return perWeave(organic, batch(f.inorganic), cfg.params.mix.adEvery);
}

type Slot = "places" | "nearby" | "popular" | "map" | "ad";

/** The first screen's slots in order (MESITA-5172): the organic lanes'
 *  places interleaved one from each (one lane per feed since MESITA-5181), one
 *  ad after every `adEvery` organic places, at most Premier's round — the
 *  shape `weaveLanes` gives the first weave. Which places fill them is the
 *  reload's shuffle; the shape is fixed. */
export function firstScreenSlots(cfg: DiscoveryConfig, key: FeedKey): Slot[] {
  const f = FEEDS[key];
  const batch = (row: string) => cfg.params.recipes[row as RecipeRow]?.batch ?? 0;
  const counts = f.organic.map((row) => splitBatch(batch(row), f.organic.length));
  const organic: Slot[] = [];
  for (let i = 0; counts.some((n) => i < n); i++) {
    f.organic.forEach((row, li) => {
      if (i < counts[li]) organic.push(row as Slot);
    });
  }
  const every = Math.floor(cfg.params.mix.adEvery);
  let ads = Math.max(0, Math.floor(batch(f.inorganic)));
  const out: Slot[] = [];
  let since = 0;
  for (const slot of organic) {
    out.push(slot);
    since++;
    if (every > 0 && since >= every && ads > 0) {
      out.push("ad");
      ads--;
      since = 0;
    }
  }
  return out;
}

const SLOT_CLASS: Record<Slot, string> = {
  places: "bg-foreground",
  nearby: "bg-foreground",
  popular: "bg-muted-foreground/40",
  map: "bg-muted-foreground",
  ad: "bg-destructive",
};

/** The first screen as squares, lane by lane, ads in red. */
function FirstScreen({ slots }: { slots: Slot[] }) {
  const n = (s: Slot) => slots.filter((x) => x === s).length;
  const parts = [
    n("places") ? `${n("places")} Places` : null,
    n("nearby") ? `${n("nearby")} Nearby` : null,
    n("popular") ? `${n("popular")} Popular` : null,
    n("map") ? `${n("map")} Map` : null,
    `${n("ad")} ads`,
  ].filter(Boolean);
  return (
    <span role="img" aria-label={`First screen: ${parts.join(", ")}`} className="flex flex-wrap gap-0.5">
      {slots.map((slot, i) => (
        <span key={i} className={cn("size-2.5 rounded-[2px]", SLOT_CLASS[slot])} />
      ))}
    </span>
  );
}


/** The feeds whose first screen would hold no ad while ads are on: Premier's
 *  ad slots silently gone (the gap is shared). */
function feedsWithoutAds(cfg: DiscoveryConfig): string[] {
  if (cfg.params.mix.adEvery <= 0) return [];
  return LIVE_FEED_KEYS.filter((k) => feedWeave(cfg, k)?.inorganic === 0).map((k) => FEEDS[k].name);
}

/** The Temperature a Home feed's row edits: its own mode's, and Nearby's for
 *  Home Places (the one every Home rank reads while Home is one list). */
const temperatureKey = (k: FeedKey): RankMode | null => (k === "map" ? null : k === "popular" ? "popular" : "nearby");

/** A feed's lanes in plain words: "Nearby Organic + Nearby Inorganic". */
const lanesOf = (key: FeedKey) => [...FEEDS[key].organic, FEEDS[key].inorganic].map(laneName).join(" + ");

export function FeedsBox(seed: ConfigSeed<DiscoveryConfig>) {
  const editor = useDiscoveryEditor(seed, BOX_SLICES.feeds);
  const { cfg, setCfg, saved, setOk, pending, loadBlocked } = editor;
  const off = pending || loadBlocked;
  const mix = cfg.params.mix;
  const patchMix = (p: Partial<DiscoveryConfig["params"]["mix"]>) => {
    setOk(false);
    setCfg((c) => ({ ...c, params: { ...c.params, mix: { ...c.params.mix, ...p } } }));
  };
  const patchMap = (p: Partial<DiscoveryConfig["map"]>) => {
    setOk(false);
    setCfg((c) => ({ ...c, map: { ...c.map, ...p } }));
  };
  const dirty = feedsDirty(cfg, saved);
  const noAds = feedsWithoutAds(cfg);
  const T = MIX_BOUNDS.temperature;
  const A = MIX_BOUNDS.adEvery;
  const P = MIX_BOUNDS.premierMultiplier;
  return (
    <SectionCard
      id="s-feeds"
      icon={<Shuffle />}
      title="Feeds"
      subtitle="What a guest sees on Home and the Map, built from its two lanes."
      right={unsaved(dirty)}
      className="scroll-mt-20"
    >
      <div className="mt-4 flex flex-col gap-4">
        <div className="flex flex-wrap items-center gap-x-4 gap-y-2 type-body">
          <span className="text-muted-foreground">Batch sizes are in Lanes</span>
          <span aria-hidden className="bg-border hidden h-5 w-px sm:block" />
          <label className="flex flex-wrap items-center gap-x-2 gap-y-1">
            <NumberCell
              ariaLabel={`Places between ads (${A.min}–${A.max}, 0 = no ads)`}
              value={mix.adEvery}
              min={A.min}
              max={A.max}
              disabled={off}
              onChange={(adEvery) => patchMix({ adEvery })}
            />
            <span>{mix.adEvery === 0 ? "no ads" : mix.adEvery === 1 ? "place between ads" : "places between ads"}</span>
            <span className="text-muted-foreground type-meta tabular-nums">
              {A.min}–{A.max}, 0 = no ads
            </span>
          </label>
          <span aria-hidden className="bg-border hidden h-5 w-px sm:block" />
          {/* MESITA-6694: Premier's rank multiplier, Pato's one number. A
              Premier place scores × this ^ the lane's Premier exponent in the
              Inorganic lanes; Organic lanes ignore it. */}
          <label className="flex flex-wrap items-center gap-x-2 gap-y-1">
            <span>Premier multiplier</span>
            <NumberCell
              ariaLabel={`Premier multiplier (${P.min}–${P.max}, 1 = no boost)`}
              value={mix.premierMultiplier}
              min={P.min}
              max={P.max}
              decimals
              disabled={off}
              onChange={(premierMultiplier) => patchMix({ premierMultiplier })}
            />
            <span className="text-muted-foreground type-meta tabular-nums">
              ×, {P.min}–{P.max}, 1 = no boost, raised to each lane&apos;s Premier exponent
            </span>
          </label>
        </div>
        <Table>
          <THead>
            <Tr>
              <Th sticky>Feed</Th>
              <Th className="align-bottom">First screen</Th>
              <Th numeric className="align-bottom">Per screen</Th>
              <Th numeric className="align-bottom whitespace-normal">
                <span className="block">Temperature</span>
                <span className="text-muted-foreground type-meta block font-normal tabular-nums">
                  {T.min}–{T.max}
                </span>
              </Th>
            </Tr>
          </THead>
          <TBody>
            {LIVE_FEED_KEYS.map((key) => {
              const f = FEEDS[key];
              const w = feedWeave(cfg, key);
              const tKey = temperatureKey(key);
              return (
                <Tr key={key}>
                  <Td sticky className="min-w-36 font-medium">
                    {f.name}
                    <span className="text-muted-foreground type-meta block font-normal">
                      {lanesOf(key)}
                      {f.distance ? "" : " · no distance"}
                    </span>
                  </Td>
                  <Td className="min-w-40 sm:min-w-56">
                    <FirstScreen slots={firstScreenSlots(cfg, key)} />
                  </Td>
                  <Td numeric className="type-meta text-muted-foreground whitespace-nowrap">
                    {w === null ? <Fixed>—</Fixed> : `${w.total} · ${w.inorganic} ads`}
                  </Td>
                  <Td numeric>
                    {tKey ? (
                      <NumberCell
                        ariaLabel={`${f.name}, Temperature`}
                        value={mix.temperature[tKey]}
                        min={T.min}
                        max={T.max}
                        decimals
                        disabled={off}
                        onChange={(v) => patchMix({ temperature: { ...mix.temperature, [tKey]: v } })}
                        className="ml-auto"
                      />
                    ) : (
                      <Fixed>—</Fixed>
                    )}
                  </Td>
                </Tr>
              );
            })}
          </TBody>
        </Table>
        <div className="text-muted-foreground type-meta flex flex-wrap items-center gap-x-4 gap-y-1">
          {([...LIVE_FEED_KEYS.flatMap((k) => FEEDS[k].organic as readonly Slot[]), "ad"] as const).map((slot) => (
            <span key={slot} className="flex items-center gap-1.5">
              <span className={cn("size-2.5 rounded-[2px]", SLOT_CLASS[slot])} />
              {slot === "ad" ? "Ad (Inorganic)" : laneName(slot)}
            </span>
          ))}
        </div>
        {/* THE MAP (Pato, 2026-11-30, MESITA-5276: "max pins shown and that
            shit are defined in the feed box, which will have a special section
            for map"): what the Map feed may show, after its two lanes weave. */}
        <Group title="Map">
          <div className="grid gap-3 sm:grid-cols-2">
            <NumberField
              label="Most pins shown"
              value={cfg.map.placesShown}
              min={MAP_PLACES_SHOWN_MIN}
              max={MAP_PLACES_SHOWN_MAX}
              disabled={off}
              hint="Full pins, each with a card in the carousel."
              onChange={(placesShown) => patchMap({ placesShown })}
            />
            <NumberField
              label="Most marks shown (pins + dots)"
              value={cfg.map.dotsShown}
              min={MAP_DOTS_SHOWN_MIN}
              max={MAP_DOTS_SHOWN_MAX}
              disabled={off}
              hint="Past the pins, the same Map feed continues as small dots with no card."
              onChange={(dotsShown) => patchMap({ dotsShown })}
            />
          </div>
          <Meta>{mapSizeHint(cfg)}</Meta>
        </Group>
      </div>
      {noAds.length > 0 ? (
        <Notice tone="warning" className="mt-4">
          {noAds.join(", ")}: {NO_ADS}.
        </Notice>
      ) : null}
      <Save editor={editor} dirty={dirty} />
      <Collapsible summary="How it works">
        <div className="flex flex-col gap-3">
          <Meta>
            A feed is what a guest sees, built from the Lanes box. Each round takes each lane&apos;s Batch size
            (set in Lanes). An ad follows every N places (N = places between ads), up to the Premier
            lane&apos;s places for the round. Rounds
            repeat until the lanes run out, and a place appears once. Guests see &ldquo;Ad&rdquo; only on a Pro
            or Max place in an ad slot. At 0 there are no ads.
          </Meta>
          <Meta>
            Home: every round is reshuffled by the feed&apos;s Temperature on every reload, ads fixed in
            place. 0 = the same order · 0.1 keeps ranking order among places the guest hasn&apos;t seen · 0.5
            mixes the top · 3+ ≈ random. Places this guest has already been shown move down either way; the
            first screen draws from the feed&apos;s first rounds. A reload (a new page load on the web; a pull, a cold start or 30 minutes away on the phone)
            and a move of more than 300 m make a new feed; the server keeps none. The Map: the same rounds,
            never shuffled; Most pins shown and Most marks shown in the Map section above cut it into pins and dots.
          </Meta>
        </div>
      </Collapsible>
    </SectionCard>
  );
}

// Social ───────────────────────────────────────────────────────────────
// Home › Social's length (MESITA-4572) and how a place's likers are ranked
// for the Home preview (MESITA-5588; edited here since MESITA-5693, Pato:
// the box states how likes are ranked and lets him change the parameters).
// One Save sends `social` whole; the server merges it and refuses a likes
// parameter outside its bounds.
const LIKES_HINTS: Record<SocialLikesKey, string> = {
  halfLifeHours: "H: a like this many hours old counts half as much as a new one.",
  followerCap: "F max: followers above this count no further. Applied in the backend only, never shown to guests.",
  unknownFollowers: "The follower count used for a liker whose followers were never read.",
};
const LIKES_FIELDS = ["halfLifeHours", "followerCap", "unknownFollowers"] as const satisfies readonly SocialLikesKey[];

// Feed ranking (MESITA-6938, Pato: "half distance de 10 y distance exponent
// de 3 sin límite de radio"). Its numbers live in `social` beside the likes
// ranking, so this card saves them: the Lanes card saves only the lanes'
// recipes.
const FEED_HINTS: Record<SocialFeedKey, string> = {
  feedHalfKm: "Proximity is ½ this far from the guest's point. No radius: farther events only sink.",
  feedDistanceExp: "How fast Proximity falls past the half distance; 0 leaves distance out.",
  feedHalfLifeHours: "An event this many hours old counts half as much as a new one.",
};

/** What the feed's numbers do, from the card as edited. */
export function socialFeedEffect(social: SocialConfig): string {
  const h = social.feedHalfKm;
  const far = 3 * h;
  const day = Math.pow(0.5, 24 / social.feedHalfLifeHours);
  return `½ at ${h} km · ${Number(far.toFixed(2))} km ×${fmtProx(proximityAt(far, h, social.feedDistanceExp))} · a day old ×${fmtProx(day)}`;
}

export function SocialDiscoveryBox(seed: ConfigSeed<DiscoveryConfig>) {
  const editor = useDiscoveryEditor(seed, BOX_SLICES.social);
  const { cfg, setCfg, saved, setOk, pending, loadBlocked } = editor;
  const off = pending || loadBlocked;
  const dirty = !same(cfg.social, saved.social);
  const set = (patch: Partial<DiscoveryConfig["social"]>) => {
    setOk(false);
    setCfg((c) => ({ ...c, social: { ...c.social, ...patch } }));
  };
  return (
    <SectionCard
      id="s-social"
      icon={<Users />}
      title="Social"
      subtitle="Home › Social's length and order, and how a place's likes are ranked for the Home preview."
      right={unsaved(dirty)}
      className="scroll-mt-20"
    >
      <div className="mt-4 grid gap-3 sm:grid-cols-2">
        <NumberField
          label="Latest events shown"
          value={cfg.social.latestEvents}
          min={SOCIAL_LATEST_EVENTS_MIN}
          max={SOCIAL_LATEST_EVENTS_MAX}
          disabled={off}
          hint="How many of the newest events the Social feed shows, then it ends."
          onChange={(latestEvents) => set({ latestEvents })}
        />
      </div>
      <div className="mt-6">
        <Group title="Feed ranking">
          <Meta>
            The feed holds the newest events (Latest events shown) and orders them. A point: no radius,
            Score = Recency × Proximity. A city: the city&apos;s circle, newest first. No location: newest first.
          </Meta>
          <code className="bg-muted text-foreground w-fit max-w-full rounded-md px-2 py-1 text-xs break-words whitespace-normal">
            Social: Score = (1/2)^(age hours / half-life) × 1 ÷ (1 + (distance ÷ half distance)^exponent)
          </code>
          <div className="grid gap-3 sm:grid-cols-3">
            {SOCIAL_FEED_KEYS.map((k) => (
              <NumberField
                key={k}
                label={SOCIAL_FEED_LABELS[k]}
                value={cfg.social[k]}
                min={SOCIAL_FEED_BOUNDS[k].min}
                max={SOCIAL_FEED_BOUNDS[k].max}
                decimals={SOCIAL_FEED_BOUNDS[k].decimals > 0}
                disabled={off}
                hint={FEED_HINTS[k]}
                onChange={(v) => set({ [k]: v })}
              />
            ))}
          </div>
          <Meta>Effect: {socialFeedEffect(cfg.social)}</Meta>
        </Group>
      </div>
      <div className="mt-6">
        <Group title="Likes ranking">
          <Meta>
            The Home preview names a place&apos;s top three likes. A newer like ranks higher, and so does a
            like from someone with more followers, up to the cap:
          </Meta>
          <code className="bg-muted text-foreground w-fit max-w-full rounded-md px-2 py-1 text-xs break-words whitespace-normal">
            score = (1/2)^(age hours / H) × log10(1 + min(followers, F max))
          </code>
          <div className="grid gap-3 sm:grid-cols-2">
            {LIKES_FIELDS.map((k) => (
              <NumberField
                key={k}
                label={SOCIAL_LIKES_LABELS[k]}
                value={cfg.social[k]}
                min={SOCIAL_LIKES_BOUNDS[k].min}
                max={SOCIAL_LIKES_BOUNDS[k].max}
                disabled={off}
                hint={LIKES_HINTS[k]}
                onChange={(v) => set({ [k]: v })}
              />
            ))}
          </div>
        </Group>
      </div>
      <Save editor={editor} dirty={dirty} />
    </SectionCard>
  );
}

// Score overlay ────────────────────────────────────────────────────────
// Home's temporary score numbers on each row's photo (MESITA-4449), on or
// off (MESITA-4757, Pato: "toggle if show score data on top of images or if
// not show it"); off by default (MESITA-6748). Display only: no rank changes. A Save moves the config
// stamp, so Home drops its cached order and the next load reads it.
export function ScoreOverlayBox(seed: ConfigSeed<DiscoveryConfig>) {
  const editor = useDiscoveryEditor(seed, BOX_SLICES.scoreOverlay);
  const { cfg, setCfg, saved, setOk, pending, loadBlocked } = editor;
  const off = pending || loadBlocked;
  const dirty = cfg.general.showScores !== saved.general.showScores;
  return (
    <SectionCard
      id="s-scores"
      icon={<Gauge />}
      title="Score overlay"
      subtitle="Home: each place's score numbers on top of its photo."
      right={unsaved(dirty)}
      className="scroll-mt-20"
    >
      <div className="mt-4">
        <SwitchRow
          label="Show scores on photos"
          checked={cfg.general.showScores}
          pending={off}
          hint="Off by default. Lane, Proximity, Google, Foursquare, Timing, Premier and Final on the phone's Home photos. Ranking does not change."
          onCheckedChange={(showScores) => {
            setOk(false);
            setCfg((c) => ({ ...c, general: { ...c.general, showScores } }));
          }}
        />
      </div>
      <Save editor={editor} dirty={dirty} />
    </SectionCard>
  );
}

// 4 ─ Map display ──────────────────────────────────────────────────────────
// Reload timing only: the pins and marks are in Feeds › Map (MESITA-5276).
const MAP_DISPLAY = ["reloadIdleSec", "reloadMinViewportPct"] as const;

export function MapDisplayBox(seed: ConfigSeed<DiscoveryConfig>) {
  const editor = useDiscoveryEditor(seed, BOX_SLICES.mapDisplay);
  const { cfg, setCfg, saved, setOk, pending, loadBlocked } = editor;
  const off = pending || loadBlocked;
  const map = (p: Partial<DiscoveryConfig["map"]>) => {
    setOk(false);
    setCfg((c) => ({ ...c, map: { ...c.map, ...p } }));
  };
  const dirty = MAP_DISPLAY.some((k) => cfg.map[k] !== saved.map[k]);
  return (
    <SectionCard
      id="s-map"
      icon={<MapPin />}
      title="Map"
      subtitle="When the Search map reloads. How many places it marks is in Feeds › Map."
      right={unsaved(dirty)}
      className="scroll-mt-20"
    >
      <div className="mt-4 flex flex-col gap-6">
        <Group title="Reload">
          <div className="grid gap-3 sm:grid-cols-2">
            <NumberField
              label="Reload after the map rests (s)"
              value={cfg.map.reloadIdleSec}
              min={MAP_RELOAD_IDLE_SEC_MIN}
              max={MAP_RELOAD_IDLE_SEC_MAX}
              decimals
              disabled={off}
              hint="At most one reload in this many seconds."
              onChange={(reloadIdleSec) => map({ reloadIdleSec })}
            />
            <NumberField
              label="Min map move to reload (% of screen)"
              value={cfg.map.reloadMinViewportPct}
              min={MAP_RELOAD_MIN_VIEWPORT_PCT_MIN}
              max={MAP_RELOAD_MIN_VIEWPORT_PCT_MAX}
              decimals
              disabled={off}
              hint="0 = any move reloads."
              onChange={(reloadMinViewportPct) => map({ reloadMinViewportPct })}
            />
          </div>
        </Group>
      </div>
      <Save editor={editor} dirty={dirty} />
      <Collapsible summary="How it works">
        <div className="flex flex-col gap-3">
          <Meta>
            The Map searches the visible circle (from the cross to the nearest edge of the map); with no
            screen yet it uses 15 km. The best Most pins shown (Feeds › Map) are full pins with a card in the carousel,
            inorganic pins included; the places after them, up to Most marks shown in all, are small dots with no card
            that say &ldquo;zoom in here&rdquo;. At or under Most pins shown there are no dots.
          </Meta>
          <Meta>
            The Search map reloads when the guest stops moving it, at most once every this many seconds
            counted from the last reload, and only if the camera has moved at least this share of the screen
            since that reload (a pan or a zoom). 0% is any move. Finger-width pans do not refetch.
          </Meta>
        </div>
      </Collapsible>
    </SectionCard>
  );
}

// 5 ─ Searchbars: one card, two bars (MESITA-4463, Pato: "merge all searchbars
// into one box"). The guest's Search bar and the Admin & Business bar (admin
// Single Place › Find, Business › Places) share one Save that writes both
// Name slices and nothing else.
export function SearchbarsBox(seed: ConfigSeed<DiscoveryConfig>) {
  const editor = useDiscoveryEditor(seed, BOX_SLICES.searchbars);
  const { cfg, setCfg, saved, setOk, pending, loadBlocked } = editor;
  const off = pending || loadBlocked;
  const name = (p: Partial<DiscoveryConfig["name"]>) => {
    setOk(false);
    setCfg((c) => ({ ...c, name: { ...c.name, ...p } }));
  };
  const deep = (p: Partial<DiscoveryConfig["name"]["deep"]>) => {
    setOk(false);
    setCfg((c) => ({ ...c, name: { ...c.name, deep: { ...c.name.deep, ...p } } }));
  };
  const admin = (p: Partial<DiscoveryConfig["name"]["admin"]>) => {
    setOk(false);
    setCfg((c) => ({ ...c, name: { ...c.name, admin: { ...c.name.admin, ...p } } }));
  };
  const root = (popularityRoot: number) => {
    setOk(false);
    setCfg((c) => ({ ...c, params: { ...c.params, popularity: { ...c.params.popularity, root: popularityRoot } } }));
  };
  const a = cfg.name.admin;
  const dirty =
    cfg.params.popularity.root !== saved.params.popularity.root ||
    !same(cfg.name.deep, saved.name.deep) ||
    !same(cfg.name.admin, saved.name.admin) ||
    cfg.name.locations !== saved.name.locations ||
    cfg.name.idleSec !== saved.name.idleSec ||
    cfg.name.popularityFloor !== saved.name.popularityFloor;
  // The guest bar compares each Google place at the Popularity root
  // (`params.popularity.root`), edited in the field beside the floor
  // (MESITA-6210).
  const floor = cfg.name.popularityFloor;
  const floorExp = cfg.params.popularity.root;
  const floorReviews = Math.max(0, (Math.pow(floor, 1 / floorExp) - 1) / 4);
  // The field's one line, computed from its current value.
  const floorHint =
    floor <= 0
      ? "Off: Google's order."
      : Math.round(floorReviews) < 1
        ? "Only places with no reviews sort last."
        : `Places under about ${timesFmt(floorReviews).replace("×", "")} reviews at 4★ sort last.`;
  return (
    <SectionCard
      id="s-name"
      icon={<Search />}
      title="Search bars"
      subtitle="Finding a place by its name, through Google."
      right={unsaved(dirty)}
      className="scroll-mt-20"
    >
      <div className="mt-4 flex flex-col gap-6">
        <Group title="Guest Search bar">
          <div className="grid gap-3 sm:grid-cols-2 lg:grid-cols-3">
            <NumberField
              label="Wait before searching (s)"
              value={cfg.name.idleSec}
              min={NAME_IDLE_SEC_MIN}
              max={NAME_IDLE_SEC_MAX}
              decimals
              disabled={off}
              hint="Seconds without typing."
              onChange={(idleSec) => name({ idleSec })}
            />
            <NumberField
              label="Max Autocomplete rows"
              value={cfg.name.deep.autoCount}
              min={0}
              max={NAME_LANE_COUNT_MAX}
              disabled={off}
              hint="0 turns Autocomplete off."
              onChange={(autoCount) => deep({ autoCount })}
            />
            <NumberField
              label="Max Text Search rows"
              value={cfg.name.deep.googleCount}
              min={0}
              max={NAME_LANE_COUNT_MAX}
              disabled={off}
              hint="0 turns Text Search off."
              onChange={(googleCount) => deep({ googleCount })}
            />
            <SwitchRow
              label="Show Locations"
              checked={cfg.name.locations}
              pending={off}
              hint="Cities and regions in the results."
              onCheckedChange={(locations) => name({ locations })}
            />
            <NumberField
              label="Minimum Google"
              value={cfg.name.popularityFloor}
              min={NAME_POPULARITY_FLOOR_MIN}
              max={NAME_POPULARITY_FLOOR_MAX}
              decimals
              disabled={off}
              hint={`${floorHint} Google score = (1 + reviews × stars)^${floorExp}.`}
              onChange={(popularityFloor) => name({ popularityFloor })}
            />
            <NumberField
              label="Popularity root"
              value={cfg.params.popularity.root}
              min={POPULARITY_ROOT_MIN}
              max={POPULARITY_ROOT_MAX}
              decimals
              disabled={off}
              hint="The exponent of Google score: 0.33 is the cube root, 1 the plain count. Moves Minimum Google only; the Map, Home and Chat do not read it."
              onChange={root}
            />
          </div>
        </Group>
        <Group title="Admin & Business search">
          <div className="grid gap-3 sm:grid-cols-2 lg:grid-cols-3">
            <NumberField
              label="Max Autocomplete rows"
              value={a.autoCount}
              min={0}
              max={NAME_LANE_COUNT_MAX}
              disabled={off}
              hint="0 turns Autocomplete off in Find."
              onChange={(autoCount) => admin({ autoCount })}
            />
            <NumberField
              label="Max Text Search rows"
              value={a.textCount}
              min={1}
              max={NAME_ADMIN_TEXT_MAX}
              disabled={off}
              hint="At least 1: Find always runs Text Search."
              onChange={(textCount) => admin({ textCount })}
            />
            <SwitchRow
              label="Show results on an empty query"
              checked={a.emptyQuery}
              pending={off}
              hint="On: Find opens on every Mesita place. Off: it waits for a query."
              onCheckedChange={(emptyQuery) => admin({ emptyQuery })}
            />
          </div>
        </Group>
      </div>
      <Save editor={editor} dirty={dirty} />
      <HowItWorks
        pipeline="name"
        summary="How it works"
        explanation={
          <p>
            Google Autocomplete and Text Search answer; Mesita never searches its own places by name. On
            the guest bar the two answer together, merged with duplicates removed; Google places whose
            Google score (at exponent {floorExp}) is under Minimum Google sort after the rest and none are
            removed. Home, the Map and Chat never hide a place for its Google score. The Admin &amp; Business
            bar is Admin › Single Place › Find, and Business › Places when an owner claims their place: it
            keeps Google&apos;s own order (rows found by both sources first, then Text Search rank, then
            Autocomplete rank), with no Minimum Google and no Locations.{" "}
            Both bars run the Name pipeline. A Google hit Mesita holds shows as that Mesita place; a place
            neither source returns is not found. Closed places never show and a row must be one of
            Mesita&apos;s place types. On the guest bar a Location (a city, a region) shows with a location
            icon and moves the map; picking a place moves the map there and makes it the first card. The
            admin bar&apos;s Text Search column is Find&apos;s own call: Mesita&apos;s place types, not
            Discovery&apos;s active check. With &ldquo;Show results on an empty query&rdquo; on, Find opens on
            every Mesita place and Business › Places shows its first page, most reviewed first; a Google-only
            hit is added to Mesita when the owner taps Add and claim.
          </p>
        }
      />
    </SectionCard>
  );
}
