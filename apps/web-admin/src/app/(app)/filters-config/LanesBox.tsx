"use client";

import { LayoutGrid } from "lucide-react";
import { NumberCell, SectionCard, Table, TBody, Td, Th, THead, Tr } from "@/components/admin-ui";
import type { ConfigSeed } from "@/components/admin-ui/use-config-editor";
import {
  isOrganicRow,
  isPremierRow,
  isPaymentRow,
  PAYMENT_ROW_FIELDS,
  LANE_KEYS,
  RECIPE_ROWS,
  offersOpen,
  RECIPE_BOUNDS,
  type DiscoveryConfig,
  type Recipe,
  type RecipeRow,
} from "./catalog";
import { FEED_KEYS, FEEDS, isIdleLane, LIVE_FEED_KEYS } from "./discovery-feeds";
import {
  BOX_SLICES,
  EVERY_LANE_ROW,
  Fixed,
  fmtProx,
  proximityAt,
  Save,
  unsaved,
  useDiscoveryEditor,
} from "./PipelineBoxes";

// 2 ─ Lanes ────────────────────────────────────────────────────────────────
//
// One table (MESITA-4463, Pato: "make ranking view a table"; design review
// 2026-11-19: 1A Effect column, 2A mode group rows, 3A kit NumberCell, 4A the
// Row column pinned and the rest scrolling inside the card on a phone).
// Split from the batches by MESITA-5151 (Pato: "Lanes (this is each
// independent lane how it works) · Feeds (lanes are built of lanes, then
// they mix)"): this box holds the numbers in each lane's score; the Feeds
// box holds how lanes are woven.

/** A multiplier that can be large (MESITA-6911: up to 4^10): whole, with separators. */
const fmtTimes = (x: number) => (x >= 100 ? Math.round(x).toLocaleString("en-US") : String(Number(x.toFixed(2))));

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
  // Shown as Commerce (Payments until MESITA-7373); the stored key stays `offersExp` (renaming it resets live config).
  { key: "offersExp", label: "Commerce exponent" },
];

/** A lane only the Map reads: its distance numbers are never scored. */
const onMapOnly = (row: RecipeRow) =>
  FEED_KEYS.every((k) => k === "map" || (!FEEDS[k].organic.includes(row) && FEEDS[k].inorganic !== row)) &&
  (FEEDS.map.organic.includes(row) || FEEDS.map.inorganic === row);

/** What the row's numbers do, computed from the row as edited (1A). */
function recipeEffect(row: RecipeRow, recipe: Recipe): string {
  const h = recipe.halfKm;
  const e = recipe.distanceExp;
  // MESITA-7373: Commerce = (1 + points) ^ exponent, points 0 to 4 (Pay
  // Bill, Small, Big, Bids); a place that offers nothing is × 1.
  if (isPaymentRow(row)) {
    const offers = (points: number) => fmtTimes(Math.pow(1 + points, recipe.offersExp));
    return `½ at ${h} km · 2 km ${fmtProx(proximityAt(2, h, e))} · offers 1 ×${offers(1)} · offers 4 ×${offers(4)}`;
  }
  // MESITA-5421: measured on the live places, a typical place open now reads
  // Rush now about 1.3 (five periods, MESITA-6217) and one closed for now about 0.7.
  const t = recipe.timingExp > 0
    ? ` · open now (1.3) ×${fmtProx(Math.pow(1.3, recipe.timingExp))} · closed now (0.7) ×${fmtProx(Math.pow(0.7, recipe.timingExp))}`
    : "";
  if (onMapOnly(row)) return `No distance on the Map${t}`;
  return `½ at ${h} km · 2 km ${fmtProx(proximityAt(2, h, e))}${t}`;
}

/** Lanes is unsaved when a recipe key differs (MESITA-5151). */
const lanesDirty = (a: DiscoveryConfig, b: DiscoveryConfig) =>
  RECIPE_ROWS.some((row) => LANE_KEYS.some((k) => a.params.recipes[row][k] !== b.params.recipes[row][k]));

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
    // MESITA-6911: Buy Credits and Pay Bill score Premier × Commerce ×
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
      <div className="flex flex-col gap-3">
        <code className="bg-muted w-fit max-w-full rounded-md px-2 py-1 text-xs break-words whitespace-normal">
          Score = Premier × Google × Foursquare × Commerce × Timing × Proximity
        </code>
        <code className="bg-muted w-fit max-w-full rounded-md px-2 py-1 text-xs break-words whitespace-normal">
          Google = ((1 − w) × stars ^ Google Stars exponent × reviews + w × growth) ^ Google exponent
        </code>
        <code className="bg-muted w-fit max-w-full rounded-md px-2 py-1 text-xs break-words whitespace-normal">
          Buy Credits and Pay Bill: Score = Premier × Commerce × Proximity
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
    </SectionCard>
  );
}
