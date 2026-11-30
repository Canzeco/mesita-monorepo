"use client";

// Discovery: ONE page (MESITA-2327). Numbers first since MESITA-4694 (Pato:
// "make it cleaner … simpler"): every card shows its numbers, one short line
// of help per field, a status line and Save; anything longer sits in a closed
// "How it works" at the card's foot. In page order:
//
//   Ranking             the lane rows, each with its batch → `params.recipes`
//   Mixing              Home's shuffle and the Inorganic lane → `params.mix`
//   Social              Home › Social's length → `social`
//   Score overlay       Home's score numbers on the photos → `general.showScores`
//   Map                 pins, dots, reload timing → four `map` keys
//   Search bars         the guest bar and the Admin & Business bar, one Save
//   How ranking works   read only, closed: the formula and which screen
//                       reads which recipe row
//
// Each card saves only its own slices (BOX_SLICES, pinned by actions.test.ts),
// so two cards can never overwrite each other. Every save carries the stamp
// this page last saw (`DiscoverySaveScope`), so a stale page is refused with
// "Config changed, reload" instead of overwriting a newer save (H-3).
// Labels follow Pato's names: Half distance, Distance exponent, Stars
// exponent, Google exponent, Premier exponent, Temperature; never "root".

import { createContext, Fragment, useContext, useEffect, useState } from "react";
import { Gauge, LayoutGrid, ListOrdered, MapPin, Search, Shuffle, Users } from "lucide-react";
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
import { getDiscoveryConfig, updateDiscoveryConfig, type DiscoverySlice } from "./actions";
import {
  isOrganicRow,
  isPremierRow,
  LANE_KEYS,
  RECIPE_ROWS,
  offersOpen,
  MAP_DOTS_SHOWN_MAX,
  SOCIAL_LATEST_EVENTS_MAX,
  SOCIAL_LATEST_EVENTS_MIN,
  MAP_DOTS_SHOWN_MIN,
  HOME_ORDER_CAP,
  PAY_PLACES_CAP,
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
  RECIPE_BOUNDS,
  type DiscoveryConfig,
  type RankMode,
  type Recipe,
  type RecipeRow,
} from "./catalog";
import { HowItWorks } from "./PipelineBox";
import { FEED_KEYS, FEEDS, type FeedKey, perWeave, splitBatch } from "./discovery-feeds";

const same = (a: unknown, b: unknown) => JSON.stringify(a) === JSON.stringify(b);

/** What each card's Save writes (actions.ts `DiscoverySlice`). Exported so
 *  actions.test.ts proves exactly these sets cannot reach each other. */
export const BOX_SLICES = {
  searchbars: ["nameDeep", "nameLocations", "nameIdle", "nameFloor", "nameAdmin"],
  // Lanes saves its Size column's Map pins and marks too (MESITA-5267).
  lanes: ["lanes", "mapSize"],
  feeds: ["feeds"],
  mapDisplay: ["mapDisplay"],
  social: ["social"],
  scoreOverlay: ["scoreOverlay"],
  // No box writes Premier's prices since MESITA-3828; the slice stays so
  // actions.test.ts keeps proving no other box can overwrite them.
  premier: ["premier"],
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
// reload".

type Stamp = {
  get: () => string | null;
  set: (updatedAt: string | null) => void;
  /** One save at a time, so each reads the stamp the one before it wrote. */
  queue: <T>(job: () => Promise<T>) => Promise<T>;
};
const PageStamp = createContext<Stamp | null>(null);

export function DiscoverySaveScope({
  initialUpdatedAt,
  children,
}: {
  initialUpdatedAt: string | null;
  children: React.ReactNode;
}) {
  const [stamp] = useState<Stamp>(() => {
    let seen = initialUpdatedAt;
    let last: Promise<unknown> = Promise.resolve();
    return {
      get: () => seen,
      set: (updatedAt) => {
        seen = updatedAt;
      },
      queue: (job) => {
        const next = last.then(job);
        last = next.catch(() => undefined);
        return next;
      },
    };
  });
  return <PageStamp.Provider value={stamp}>{children}</PageStamp.Provider>;
}

function useDiscoveryEditor(seed: ConfigSeed<DiscoveryConfig>) {
  const stamp = useContext(PageStamp);
  const editor = useConfigEditor({
    ...seed,
    load: getDiscoveryConfig,
    onLoaded: (r) => {
      stamp?.set(r.updatedAt);
    },
  });
  return { ...editor, stamp };
}

type Editor = ReturnType<typeof useDiscoveryEditor>;

/** Save, its states (unsaved · saving · saved · save failed) and the last
 *  save's date. A refused save ("Config changed, reload", "Saved by an older
 *  server, retry") shows here and keeps the edits. */
function Save({ editor, dirty, slices }: { editor: Editor; dirty: boolean; slices: readonly DiscoverySlice[] }) {
  const { pending, ok, loadBlocked, error, updatedAt, saveWith, stamp } = editor;
  const save = () =>
    saveWith((c) => {
      const write = async () => {
        const r = await updateDiscoveryConfig(c, [...slices], stamp ? stamp.get() : updatedAt);
        if (r.ok) stamp?.set(r.updatedAt);
        return r;
      };
      return stamp ? stamp.queue(write) : write();
    });
  useUnsavedGuard(dirty);
  return (
    <>
      {/* One status line: unsaved, else when it was last saved. */}
      {dirty && !pending ? (
        <p className="text-muted-foreground mt-4 type-meta">Unsaved changes</p>
      ) : updatedAt ? (
        <p className="text-muted-foreground mt-4 type-meta">Last saved {formatShortDate(updatedAt)}</p>
      ) : null}
      {error && !loadBlocked ? <Notice className="mt-4">{error}</Notice> : null}
      <SaveRow
        pending={pending}
        dirty={dirty}
        ok={ok && !dirty}
        onClick={save}
        loadError={loadBlocked ? error : null}
      />
    </>
  );
}

/** While a card has unsaved edits, the browser asks before the page is closed
 *  or reloaded (MESITA-4694): the jump row makes it easy to leave an edited
 *  card behind. Leaving by the sidebar is not guarded. */
function useUnsavedGuard(dirty: boolean) {
  useEffect(() => {
    if (!dirty) return;
    const ask = (e: BeforeUnloadEvent) => e.preventDefault();
    window.addEventListener("beforeunload", ask);
    return () => window.removeEventListener("beforeunload", ask);
  }, [dirty]);
}

/** The card's `right` slot: "Unsaved" beside the title while it has edits, so
 *  it shows from the top of the card and when jumped to. */
const unsaved = (dirty: boolean) => (dirty ? <Chip>Unsaved</Chip> : undefined);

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
// Mirrors proximityFromDistance in _shared/pipeline-signals.ts; the helper lines under each row are computed
// from that row's own numbers.

/** Proximity at d km: 1 ÷ (1 + (d ÷ Half distance)^Distance exponent). */
function proximityAt(d: number, halfKm: number, exp: number): number {
  return 1 / (1 + Math.pow(d / halfKm, exp));
}

const fmtProx = (p: number) => (p >= 0.01 ? p.toFixed(2) : p.toPrecision(1));

/** The Lanes table (MESITA-5202, Pato 2026-11-29: "Nearby Organic, Nearby
 *  Inorganic, Popular Organic, Popular Inorganic, Map Organic, Map
 *  Inorganic, Paypage Inorganic"): an Organic and an Inorganic lane per
 *  feed, then the Pay page's one list (Prepay and Pay Bill, MESITA-5172).
 *  Names only: the stored keys keep `Premier` (a renamed key resets live
 *  config). The first column is the lane. */
const LANE_ROWS: readonly { row: RecipeRow; name: string; group: string }[] = [
  { row: "nearby", name: "Nearby Organic", group: "Organic" },
  { row: "nearbyPremier", name: "Nearby Inorganic", group: "Inorganic" },
  { row: "popular", name: "Popular Organic", group: "Organic" },
  { row: "popularPremier", name: "Popular Inorganic", group: "Inorganic" },
  { row: "map", name: "Map Organic", group: "Organic" },
  { row: "mapPremier", name: "Map Inorganic", group: "Inorganic" },
  { row: "pay", name: "Paypage Inorganic", group: "Prepay and Pay Bill" },
];

/** The feeds that read a lane, for the note under its name. */
const feedsReading = (row: RecipeRow) =>
  FEED_KEYS.filter((k) => FEEDS[k].organic.includes(row) || FEEDS[k].inorganic === row).map((k) => FEEDS[k].name);

/** Under the name: organic or inorganic, and the feeds that read it. */
function laneNote(row: RecipeRow, group: string): string {
  const feeds = feedsReading(row);
  const parts = [group];
  if (isPremierRow(row)) parts.push("every place, Premier first");
  if (feeds.length > 0) parts.push(feeds.join(", "));
  return parts.join(" · ");
}

// 1 ─ How places are ranked ───────────────────────────────────────────────
export function HowRankedCard() {
  const uses: readonly [string, string][] = [
    ["Home › Nearby", "Nearby Organic + Nearby Inorganic"],
    ["Home › Popular", "Popular Organic + Popular Inorganic"],
    ["Home › a family chip", "The bar's feed (Nearby or Popular), inside that family."],
    ["Chat", "Nearby Organic, inside its 15 km circle. No Inorganic lane, no shuffle."],
    ["The place screen's score", "Popular Organic"],
    ["Search map", "Map Organic + Map Inorganic with no distance in the score. A family chip only filters."],
    ["Pay and Prepay", "Paypage Inorganic. The list still orders by distance."],
  ];
  return (
    <SectionCard
      id="s-how"
      icon={<ListOrdered />}
      title="How ranking works"
      subtitle="The formula, the words, and which screen reads which row."
      className="scroll-mt-20"
    >
      {/* Closed; the jump row opens it (`#s-how > details`). No id of its own. */}
      <Collapsible summary="Read it">
      <div className="flex flex-col gap-4">
        <code className="bg-muted w-fit max-w-full rounded-md px-2 py-1 text-xs break-words whitespace-normal">
          Score = Premier × Google × Foursquare × Offers × Timing × Proximity
        </code>
        <div className="text-foreground flex max-w-3xl flex-col gap-2 text-sm leading-relaxed">
          <p>
            Proximity = 1 ÷ (1 + (distance ÷ Half distance) ^ Distance exponent): 1 at the guest, ½ at the
            Half distance. With no location it counts as 1. The Map has no Proximity: the visible circle
            decides who is on it, never the order.
          </p>
          <p>
            Premier is the place&apos;s plan: 1 with no plan, 2 for Pro, 3 for Max. The plan&apos;s weight in
            the score is Premier ^ Premier exponent, so exponent 2 reads 1 · 4 · 9. Every place can take an
            inorganic slot; only a Pro or Max place there wears &ldquo;Ad&rdquo;.
          </p>
          <p>
            Every feed has two lanes: an Organic lane and an Inorganic lane (its ad slots). Nearby
            Organic is close, Popular Organic well known in a wider circle, Map Organic the Search
            map&apos;s order. Home&apos;s top bar picks Nearby (Nearby Organic + Nearby Inorganic) or
            Popular (Popular Organic + Popular Inorganic); a family chip under it keeps that feed, inside
            the family. The Map is Map Organic + Map Inorganic with distance left out of the score.
            Paypage Inorganic orders the Pay page. The Organic lanes keep Premier exponent 0, so a plan
            never moves them. The Inorganic lanes rank every place, Premier first; guests see
            &ldquo;Ad&rdquo; only on a Pro or Max place there.
          </p>
          <p>
            Two boxes: <strong>Lanes</strong> holds each lane&apos;s score numbers; <strong>Feeds</strong> holds
            how lanes are woven into what a guest sees. Each lane gives its <strong>batch</strong> per
            weave. A weave takes the organic batch, then one inorganic place after every N organic places (N =
            Organic places between inorganic ones)
            places, up to the inorganic batch. A place appears once. Home and the Map weave the same way;
            the first weave is Home&apos;s first screen, and on the Map, Most pins shown and Most marks shown
            cut the woven feed into pins and dots.
          </p>
          <p>
            w is the growth share. It is 0 until Fast Update has two snapshots at least 7 days apart in the
            last 90 days. Then w = 0.20 + 0.60 × min(observed days ÷ 30, 1): about 34% recent at 7 days and
            80% recent at 30 days, and it never goes higher. A place with no usable history scores
            (stars × reviews) ^ Google exponent. Growth is that place&apos;s new reviews per day, scaled to the
            local review base. A place we watched that did not gain reviews mixes in zero.
          </p>
          <p>
            Foursquare = 1 + raw ^ Foursquare exponent. The factor is always 1, so the boost is at most 2×.
            A higher exponent concentrates it near the top of Foursquare&apos;s 0–1 scale. Exponent 0 makes
            any present score a 2× boost. A missing score, or a measured 0, is 1×.
          </p>
          <p>
            Offers = offer points ^ Offers exponent. The points are the percents that place has on, added
            once: small, medium and big bonus, plus welcome, returning, welcome VIP and returning VIP.
            Exponent 0 means the multiplier is 1. Exponent above
            0 and no points means the score is 0. Home and Map stay at 0 for now. Pay and Prepay edit it.
          </p>
          <p>A place with no reviews or no stars scores 0 and ranks last; it is never hidden.</p>
        </div>
        <Group title="Which screen reads which row">
          <ul className="divide-border flex flex-col divide-y text-sm">
            {uses.map(([screen, row]) => (
              <li key={screen} className="flex flex-col gap-0.5 py-2 sm:flex-row sm:gap-4">
                <span className="font-medium sm:w-56 sm:shrink-0">{screen}</span>
                <span className="text-muted-foreground">{row}</span>
              </li>
            ))}
          </ul>
        </Group>
      </div>
      <HowItWorks
        pipeline="catalog"
        summary="How Home and Chat rank, in full"
        explanation={
          <p>
            Home ranks every Mesita place for the guest&apos;s location in its lanes, weaves them, then
            shuffles every batch, ads fixed, with places the guest hasn&apos;t seen first. The server
            keeps no feed: each reload is a new one. There is no radius: a far place is never cut, only lowered.
          </p>
        }
      />
      <HowItWorks
        pipeline="map"
        summary="How the Search map ranks, in full"
        explanation={
          <p>
            The Search tab&apos;s pins: every Mesita place inside the visible circle, ranked by the Map rows.
            Distance only decides who is on the map, never the order. Never shuffled.
          </p>
        }
      />
      </Collapsible>
    </SectionCard>
  );
}

// 2 ─ Lanes ────────────────────────────────────────────────────────────────
//
// One table (MESITA-4463, Pato: "make ranking view a table"; design review
// 2026-11-19: 1A Effect column, 2A mode group rows, 3A kit NumberCell, 4A the
// Row column pinned and the rest scrolling inside the card on a phone).
// Split from the batches by MESITA-5151 (Pato: "Lanes (this is each
// independent lane how it works) · Feeds (lanes are built of lanes, then
// they mix)"): this box holds the numbers in each lane's score; the Feeds
// box holds how lanes are woven.

type LaneKey = "batch" | "halfKm" | "distanceExp" | "timingExp" | "googleExp" | "foursquareExponent" | "premierExp" | "offersExp";

const LANE_COLUMNS: readonly { key: LaneKey; label: string }[] = [
  // First (MESITA-5262): the places a lane gives each round.
  { key: "batch", label: "Batch size" },
  { key: "halfKm", label: "Half distance (km)" },
  { key: "distanceExp", label: "Distance exponent" },
  { key: "timingExp", label: "Timing exponent" },
  { key: "googleExp", label: "Google exponent" },
  { key: "foursquareExponent", label: "Foursquare exponent" },
  { key: "premierExp", label: "Premier exponent" },
  { key: "offersExp", label: "Offers exponent" },
];

/** A lane only the Map reads: its distance numbers are never scored. */
const onMapOnly = (row: RecipeRow) =>
  FEED_KEYS.every((k) => k === "map" || (!FEEDS[k].organic.includes(row) && FEEDS[k].inorganic !== row)) &&
  (FEEDS.map.organic.includes(row) || FEEDS.map.inorganic === row);

/** What the row's numbers do, computed from the row as edited (1A). */
function recipeEffect(row: RecipeRow, recipe: Recipe): string {
  const h = recipe.halfKm;
  const e = recipe.distanceExp;
  const t = recipe.timingExp > 0 ? ` · closed ×${fmtProx(Math.pow(0.5, recipe.timingExp))}` : "";
  if (onMapOnly(row)) return `No distance on the Map${t}`;
  if (h == null || e == null) return `No distance${t}`;
  return `½ at ${h} km · 2 km ${fmtProx(proximityAt(2, h, e))}${t}`;
}

/** A value the server forces: plain muted text, never an input (C1, L-1). */
const Fixed = ({ children }: { children: React.ReactNode }) => (
  <span className="text-muted-foreground">{children}</span>
);

/** Lanes is unsaved when a recipe key or the Map's size differs
 *  (MESITA-5151, MESITA-5267). */
const lanesDirty = (a: DiscoveryConfig, b: DiscoveryConfig) =>
  RECIPE_ROWS.some((row) => LANE_KEYS.some((k) => a.params.recipes[row][k] !== b.params.recipes[row][k])) ||
  MAP_SIZE.some((k) => a.map[k] !== b.map[k]);

/** The `map` keys the Size column edits (MESITA-5267). */
const MAP_SIZE = ["placesShown", "dotsShown"] as const;

/** The Map feed's pins and marks in words, for the Size cell (moved from
 *  the Map box, MESITA-5267). */
function mapSizeHint(cfg: DiscoveryConfig, saved: DiscoveryConfig): string {
  const pins = cfg.map.placesShown;
  const marks = cfg.map.dotsShown;
  const w = feedWeave(saved, "map");
  const per = w === null ? null : pins / w.total;
  const weaves = per === null ? "" : ` = ${Number.isInteger(per) ? per : per.toFixed(1)} ${per === 1 ? "weave" : "weaves"}`;
  const dots = marks <= pins ? "no dots" : `then ${marks - pins} dots`;
  return `Shared by both Map lanes: ${pins} pins${weaves}, ${dots}.`;
}

export function LanesBox(seed: ConfigSeed<DiscoveryConfig>) {
  const editor = useDiscoveryEditor(seed);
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
  const patchMap = (p: Partial<DiscoveryConfig["map"]>) => {
    setOk(false);
    setCfg((c) => ({ ...c, map: { ...c.map, ...p } }));
  };
  // THE SIZE COLUMN (Pato, 2026-11-30, MESITA-5267: "map should also ask for
  // size"): how many places a lane can give. Only the Map has a knob (its
  // pins and marks, one cell over both Map rows: the feed shares them); Home
  // and the Paypage show their code caps.
  const sizeCell = (row: RecipeRow) => {
    if (row === "mapPremier") return null;
    if (row === "map") {
      return (
        <Td numeric rowSpan={2} className="align-middle">
          <div className="flex flex-col items-end gap-1.5">
            <label className="flex items-center gap-2">
              <span className="text-muted-foreground type-meta">Pins</span>
              <NumberCell
                ariaLabel={`Map, most pins shown (${MAP_PLACES_SHOWN_MIN}–${MAP_PLACES_SHOWN_MAX})`}
                value={cfg.map.placesShown}
                min={MAP_PLACES_SHOWN_MIN}
                max={MAP_PLACES_SHOWN_MAX}
                disabled={off}
                onChange={(placesShown) => patchMap({ placesShown })}
              />
            </label>
            <label className="flex items-center gap-2">
              <span className="text-muted-foreground type-meta">Marks</span>
              <NumberCell
                ariaLabel={`Map, most marks shown, pins + dots (${MAP_DOTS_SHOWN_MIN}–${MAP_DOTS_SHOWN_MAX})`}
                value={cfg.map.dotsShown}
                min={MAP_DOTS_SHOWN_MIN}
                max={MAP_DOTS_SHOWN_MAX}
                disabled={off}
                onChange={(dotsShown) => patchMap({ dotsShown })}
              />
            </label>
            <span className="text-muted-foreground type-meta max-w-40 text-right whitespace-normal">
              {mapSizeHint(cfg, saved)}
            </span>
          </div>
        </Td>
      );
    }
    const cap = row === "pay" ? PAY_PLACES_CAP : HOME_ORDER_CAP;
    return (
      <Td numeric>
        <Fixed>All, up to {cap.toLocaleString("en-US")}</Fixed>
      </Td>
    );
  };
  const cell = (row: RecipeRow, rowName: string, key: LaneKey, label: string) => {
    const recipe = cfg.params.recipes[row];
    if (isOrganicRow(row) && key === "premierExp") return <Fixed>0</Fixed>;
    if (onMapOnly(row) && (key === "halfKm" || key === "distanceExp")) return <Fixed>—</Fixed>;
    if (!offersOpen(row) && key === "offersExp") return <Fixed>0</Fixed>;
    return (
      <NumberCell
        ariaLabel={`${rowName}, ${label}`}
        value={key === "batch" ? (recipe.batch ?? 10) : (recipe[key] as number)}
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
          Score = Premier × Google × Foursquare × Offers × Timing × Proximity
        </code>
        <Table>
          <THead>
            <Tr>
              <Th sticky>Lane</Th>
              {LANE_COLUMNS.map(({ key, label }) => (
                <Fragment key={key}>
                  <Th numeric className="align-bottom whitespace-normal">
                    <span className="block">{label}</span>
                    <span className="text-muted-foreground type-meta block font-normal tabular-nums">
                      {RECIPE_BOUNDS[key].min}–{RECIPE_BOUNDS[key].max}
                    </span>
                  </Th>
                  {key === "batch" ? (
                    <Th numeric className="align-bottom whitespace-normal">
                      <span className="block">Size</span>
                      <span className="text-muted-foreground type-meta block font-normal">places in all</span>
                    </Th>
                  ) : null}
                </Fragment>
              ))}
              <Th className="align-bottom">Effect</Th>
            </Tr>
          </THead>
          <TBody>
            {LANE_ROWS.map(({ row, name, group }) => (
              <Tr key={row}>
                <Td sticky className="font-medium">
                  {name}
                  <span className="text-muted-foreground type-meta block font-normal">
                    {laneNote(row, group)}
                  </span>
                </Td>
                {LANE_COLUMNS.map(({ key, label }) => (
                  <Fragment key={key}>
                    <Td numeric>{cell(row, name, key, label)}</Td>
                    {key === "batch" ? sizeCell(row) : null}
                  </Fragment>
                ))}
                <Td className="text-muted-foreground type-meta min-w-48 whitespace-normal">
                  {recipeEffect(row, cfg.params.recipes[row])}
                </Td>
              </Tr>
            ))}
          </TBody>
        </Table>
      </div>
      <Save editor={editor} dirty={dirty} slices={BOX_SLICES.lanes} />
      <Collapsible summary="How it works">
        <div className="flex flex-col gap-3">
        <Meta>
          A lane is one ranked list: the numbers below decide each place&apos;s score in it. How lanes
          are woven into what a guest sees is the Feeds box. Half distance{" "}
          {RECIPE_BOUNDS.halfKm.min}–{RECIPE_BOUNDS.halfKm.max} km and Distance exponent{" "}
          {RECIPE_BOUNDS.distanceExp.min}–{RECIPE_BOUNDS.distanceExp.max} are left out on the Map: the
          visible circle decides who is on it, never the order. Google exponent{" "}
          {RECIPE_BOUNDS.googleExp.min}–{RECIPE_BOUNDS.googleExp.max}. Foursquare exponent{" "}
          {RECIPE_BOUNDS.foursquareExponent.min}–{RECIPE_BOUNDS.foursquareExponent.max}; the factor is always 1.
          Premier exponent {RECIPE_BOUNDS.premierExp.min}–{RECIPE_BOUNDS.premierExp.max}: the plan (no plan 1,
          Pro 2, Max 3) to this power, so 2 reads 1 · 4 · 9. Organic lanes stay at 0. Offers exponent {RECIPE_BOUNDS.offersExp.min}–{RECIPE_BOUNDS.offersExp.max}.
          Home and Map stay at 0. Paypage Inorganic edits it. Timing exponent{" "}
          {RECIPE_BOUNDS.timingExp.min}–{RECIPE_BOUNDS.timingExp.max}: Timing = (0.5 + 0.5 × x) ^ this, where x is how usable
          the place is over the next 10 hours (its hours, its own clock): a place counts as open until 45 min before it
          closes, and each hour counts half the one before. Open the whole window is × 1; closed the whole window is × ½
          per step, so 4 is × 1/16. No hours reads x = ½. 0 is off. Effect: where Proximity is ½, its value at 2 km, and
          what a place closed for 10 hours keeps.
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

const laneName = (row: string) => LANE_ROWS.find((l) => l.row === row)?.name ?? row;
const NO_ADS = "no ads: the gap between ads is bigger than a round's places";

/** Feeds is unsaved only when `params.mix` differs (MESITA-5151); the
 *  batches moved to Lanes (MESITA-5262). */
const feedsDirty = (a: DiscoveryConfig, b: DiscoveryConfig) => !same(a.params.mix, b.params.mix);

/** One feed's full weave from a config: organic, inorganic and total. Each
 *  organic lane gives its batch split by the feed's organic lane count. */
function feedWeave(cfg: DiscoveryConfig, key: FeedKey) {
  const f = FEEDS[key];
  const batch = (row: string) => cfg.params.recipes[row as RecipeRow]?.batch ?? Number.NaN;
  const organic = f.organic.reduce((n, row) => n + splitBatch(batch(row), f.organic.length), 0);
  if (f.organic.some((row) => !Number.isFinite(batch(row)))) return null;
  return perWeave(organic, batch(f.inorganic), cfg.params.mix.adEvery);
}

type Slot = "nearby" | "popular" | "map" | "ad";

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
  nearby: "bg-foreground",
  popular: "bg-muted-foreground/40",
  map: "bg-muted-foreground",
  ad: "bg-destructive",
};

/** The first screen as squares, lane by lane, ads in red. */
function FirstScreen({ slots }: { slots: Slot[] }) {
  const n = (s: Slot) => slots.filter((x) => x === s).length;
  const parts = [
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
  return FEED_KEYS.filter((k) => feedWeave(cfg, k)?.inorganic === 0).map((k) => FEEDS[k].name);
}

const isHomeFeed = (k: FeedKey): k is RankMode => k === "nearby" || k === "popular";

/** A feed's lanes in plain words: "Nearby Organic + Nearby Inorganic". */
const lanesOf = (key: FeedKey) => [...FEEDS[key].organic, FEEDS[key].inorganic].map(laneName).join(" + ");

export function FeedsBox(seed: ConfigSeed<DiscoveryConfig>) {
  const editor = useDiscoveryEditor(seed);
  const { cfg, setCfg, saved, setOk, pending, loadBlocked } = editor;
  const off = pending || loadBlocked;
  const mix = cfg.params.mix;
  const patchMix = (p: Partial<DiscoveryConfig["params"]["mix"]>) => {
    setOk(false);
    setCfg((c) => ({ ...c, params: { ...c.params, mix: { ...c.params.mix, ...p } } }));
  };
  const dirty = feedsDirty(cfg, saved);
  const noAds = feedsWithoutAds(cfg);
  const T = MIX_BOUNDS.temperature;
  const A = MIX_BOUNDS.adEvery;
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
          <span aria-hidden className="bg-border h-5 w-px" />
          <label className="flex items-center gap-2">
            <NumberCell
              ariaLabel={`Places between ads (${A.min}–${A.max}, 0 = no ads)`}
              value={mix.adEvery}
              min={A.min}
              max={A.max}
              disabled={off}
              onChange={(adEvery) => patchMix({ adEvery })}
            />
            <span>{mix.adEvery === 0 ? "no ads" : mix.adEvery === 1 ? "place between ads" : "places between ads"}</span>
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
            {FEED_KEYS.map((key) => {
              const f = FEEDS[key];
              const w = feedWeave(cfg, key);
              return (
                <Tr key={key}>
                  <Td sticky className="font-medium">
                    {f.name}
                    <span className="text-muted-foreground type-meta block font-normal">
                      {lanesOf(key)}
                      {f.distance ? "" : " · no distance"}
                    </span>
                  </Td>
                  <Td className="min-w-56">
                    <FirstScreen slots={firstScreenSlots(cfg, key)} />
                  </Td>
                  <Td numeric className="type-meta text-muted-foreground whitespace-nowrap">
                    {w === null ? <Fixed>—</Fixed> : `${w.total} · ${w.inorganic} ads`}
                  </Td>
                  <Td numeric>
                    {isHomeFeed(key) ? (
                      <NumberCell
                        ariaLabel={`${f.name}, Temperature`}
                        value={mix.temperature[key]}
                        min={T.min}
                        max={T.max}
                        decimals
                        disabled={off}
                        onChange={(v) => patchMix({ temperature: { ...mix.temperature, [key]: v } })}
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
          {(["nearby", "popular", "map", "ad"] as const).map((slot) => (
            <span key={slot} className="flex items-center gap-1.5">
              <span className={cn("size-2.5 rounded-[2px]", SLOT_CLASS[slot])} />
              {slot === "ad" ? "Ad (Inorganic)" : laneName(slot)}
            </span>
          ))}
        </div>
      </div>
      {noAds.length > 0 ? (
        <Notice tone="warning" className="mt-4">
          {noAds.join(", ")}: {NO_ADS}.
        </Notice>
      ) : null}
      <Save editor={editor} dirty={dirty} slices={BOX_SLICES.feeds} />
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
            first screen draws from Nearby&apos;s first round and Popular&apos;s first three. A reload (a new page load on the web; a pull, a cold start or 30 minutes away on the phone)
            and a move of more than 300 m make a new feed; the server keeps none. The Map: the same rounds,
            never shuffled; Most pins shown and Most marks shown in the Map box cut it into pins and dots.
          </Meta>
        </div>
      </Collapsible>
    </SectionCard>
  );
}

// Social discovery ─────────────────────────────────────────────────────
// Home › Social (MESITA-4572, Pato: "display number of latest events. easy
// peasy. nothing else").
export function SocialDiscoveryBox(seed: ConfigSeed<DiscoveryConfig>) {
  const editor = useDiscoveryEditor(seed);
  const { cfg, setCfg, saved, setOk, pending, loadBlocked } = editor;
  const off = pending || loadBlocked;
  const dirty = cfg.social.latestEvents !== saved.social.latestEvents;
  return (
    <SectionCard
      id="s-social"
      icon={<Users />}
      title="Social"
      subtitle="Home › Social: everyone's newest events near the guest."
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
          onChange={(latestEvents) => {
            setOk(false);
            setCfg((c) => ({ ...c, social: { latestEvents } }));
          }}
        />
      </div>
      <Save editor={editor} dirty={dirty} slices={BOX_SLICES.social} />
    </SectionCard>
  );
}

// Score overlay ────────────────────────────────────────────────────────
// Home's temporary score numbers on each row's photo (MESITA-4449), on or
// off (MESITA-4757, Pato: "toggle if show score data on top of images or if
// not show it"). Display only: no rank changes. A Save moves the config
// stamp, so Home drops its cached order and the next load reads it.
export function ScoreOverlayBox(seed: ConfigSeed<DiscoveryConfig>) {
  const editor = useDiscoveryEditor(seed);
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
          hint="Lane, Google, Foursquare, Popularity, Proximity, Premier and Final. Ranking does not change."
          onCheckedChange={(showScores) => {
            setOk(false);
            setCfg((c) => ({ ...c, general: { ...c.general, showScores } }));
          }}
        />
      </div>
      <Save editor={editor} dirty={dirty} slices={BOX_SLICES.scoreOverlay} />
    </SectionCard>
  );
}

// 4 ─ Map display ──────────────────────────────────────────────────────────
// Reload timing only: the pins and marks moved to Lanes' Size (MESITA-5267).
const MAP_DISPLAY = ["reloadIdleSec", "reloadMinViewportPct"] as const;

export function MapDisplayBox(seed: ConfigSeed<DiscoveryConfig>) {
  const editor = useDiscoveryEditor(seed);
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
      subtitle="When the Search map reloads. How many places it marks is the Map lanes' Size, in Lanes."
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
      <Save editor={editor} dirty={dirty} slices={BOX_SLICES.mapDisplay} />
      <Collapsible summary="How it works">
        <div className="flex flex-col gap-3">
          <Meta>
            The Map searches the visible circle (from the cross to the nearest edge of the map); with no
            screen yet it uses 15 km. The best Pins (Lanes › Size) are full pins with a card in the carousel,
            inorganic pins included; the places after them, up to Marks in all, are small dots with no card
            that say &ldquo;zoom in here&rdquo;. At or under Pins there are no dots.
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
  const editor = useDiscoveryEditor(seed);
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
  const a = cfg.name.admin;
  const dirty =
    !same(cfg.name.deep, saved.name.deep) ||
    !same(cfg.name.admin, saved.name.admin) ||
    cfg.name.locations !== saved.name.locations ||
    cfg.name.idleSec !== saved.name.idleSec ||
    cfg.name.popularityFloor !== saved.name.popularityFloor;
  // The floor is read at the SAVED Popularity exponent the Name pipeline still
  // uses (`params.popularity.root`, retired by MESITA-4457): an unsaved edit
  // elsewhere does not change this readout.
  const floor = cfg.name.popularityFloor;
  const floorExp = saved.params.popularity.root;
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
              label="Minimum Popularity"
              value={cfg.name.popularityFloor}
              min={NAME_POPULARITY_FLOOR_MIN}
              max={NAME_POPULARITY_FLOOR_MAX}
              decimals
              disabled={off}
              hint={floorHint}
              onChange={(popularityFloor) => name({ popularityFloor })}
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
      <Save editor={editor} dirty={dirty} slices={BOX_SLICES.searchbars} />
      <HowItWorks
        pipeline="name"
        summary="How it works"
        explanation={
          <p>
            Google Autocomplete and Text Search answer; Mesita never searches its own places by name. On
            the guest bar the two answer together, merged with duplicates removed; Google places whose
            Popularity (at exponent {floorExp}) is under Minimum Popularity sort after the rest and none are
            removed. Home, the Map and Chat never hide a place for its Popularity. The Admin &amp; Business
            bar is Admin › Single Place › Find, and Business › Places when an owner claims their place: it
            keeps Google&apos;s own order (rows found by both sources first, then Text Search rank, then
            Autocomplete rank), with no Minimum Popularity and no Locations.{" "}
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
