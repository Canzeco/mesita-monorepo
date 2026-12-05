"use server";

// Server actions for Discovery (Params). Thin wrappers over the admin-* Edge
// Functions via the Result-style efInvoke (never throws) — same contract as
// the other config pages' actions.
//
// Backed by the `discovery` section of admin-config-get /
// admin-config-update, which read and write the discovery_config jsonb on
// the public.app_config singleton. No client ever touches the DB.
//
// THE WRITE (MESITA-4454). Each card saves only its own slices, laid over a
// fresh read of the live blob, and the server lays that again over what it
// stores (`params` and `map` merge one level down), so no card can erase
// another card's keys, and an unknown key survives (H-2). Every save carries
// `expectedUpdatedAt`, the stamp the page last saw: the server refuses a
// stale page, and a save with no stamp, with 409 `config_conflict` and writes
// nothing (H-3, DX-g, MESITA-5631). After a save the answer
// must carry what was written, or the server that took it is an older build
// that dropped it.

import type { ActionResult } from "@/lib/action-result";
import { efInvoke } from "@/lib/supabase-ef";
import {
  coerceConfig,
  type DiscoveryConfig,
  LANE_KEYS,
  type Recipe,
  type Recipes,
  RECIPE_ROWS,
  type RecipeRow,
  socialLikesError,
} from "./catalog";

type GetDiscoveryConfigResult = ActionResult<{
  config: DiscoveryConfig;
  updatedAt: string | null;
}>;

export async function getDiscoveryConfig(): Promise<GetDiscoveryConfigResult> {
  const r = await efInvoke<{ config: unknown; updatedAt: string | null }>(
    "admin-config-get",
    { section: "discovery" },
  );
  if (!r.ok) return { ok: false, error: r.error };
  return { ok: true, config: coerceConfig(r.data.config), updatedAt: r.data.updatedAt ?? null };
}

type UpdateDiscoveryConfigResult = ActionResult<{
  config: DiscoveryConfig;
  updatedAt: string | null;
}>;

export type DiscoverySlice =
  | "general"
  // The Score overlay card (MESITA-4757): `general.showScores` alone, never
  // `requireActive`.
  | "scoreOverlay"
  // The Map display card (MESITA-4454): the reload timing of `map`, never
  // the Catalog's page size or the floors. The pin counts moved to
  // `mapSize` (MESITA-5267).
  | "mapDisplay"
  // The Map's pins and marks: `map.placesShown` and `map.dotsShown`, nothing
  // else. Lanes' Size column under MESITA-5267; Feeds' Map section since MESITA-5276.
  | "mapSize"
  // A narrow map slice (MESITA-1681): the Map floors write only
  // its own fields of `map` (the Families switches, `mapSupers`, went in
  // MESITA-2687).
  | "mapFloors"
  | "nameFast"
  | "nameDeep"
  // The Chat Agent's prompt (MESITA-2303), on the Deep box since MESITA-2327.
  | "chat"
  // The Lanes card (MESITA-5151, was Ranking): every recipe row's keys
  // (`LANE_KEYS`, `batch` included since MESITA-5262), laid over the live rows.
  | "lanes"
  // The Feeds card (MESITA-5151, was Mixing): `params.mix` only (the batches
  // moved to Lanes, MESITA-5262). `map.catalogPageSize` stays unwritten (MESITA-4517).
  | "feeds"
  | "deep"
  // The Social card (MESITA-4572): `social`, sent whole: the feed's length
  // and the three likes ranking parameters (MESITA-5693).
  | "social"
  // Name's Locations switch (MESITA-2319).
  | "nameLocations"
  // Name's idle seconds and Name by Admin's caps (MESITA-2322).
  | "nameIdle"
  | "nameAdmin"
  // Name's Minimum Popularity (MESITA-3086): only the Name box writes it.
  | "nameFloor";

/** The `map` keys the Map display card owns (MESITA-4454): reload timing
 *  since MESITA-5267. */
const MAP_DISPLAY_KEYS = ["reloadIdleSec", "reloadMinViewportPct"] as const;
/** The `map` keys Feeds' Map section owns (MESITA-5276; Lanes' Size under MESITA-5267). */
const MAP_SIZE_KEYS = ["placesShown", "dotsShown"] as const;

/** Shown when the row moved since the page read it, or the page holds no
 *  stamp to save against (409 config_conflict). */
const CONFLICT = "Config changed, reload";
/** Shown when the answer lacks a slice just written: an older server build
 *  took the save and dropped it. */
const OLDER_SERVER = "Saved by an older server, retry";
/** A Feeds save whose answer blanks a Map batch: the Edge Function is the
 *  build before MESITA-5151 (it lands minutes after the admin). The other
 *  fields were stored. */
const OLDER_SERVER_LANES = "The three lanes need the new server; retry in a few minutes";

/** `keys` of every row in `sent`, laid over `live` row by row, over the
 *  union of both row sets so no row is dropped (MESITA-5151). */
function layRecipes(live: Recipes, sent: Recipes, keys: readonly (keyof Recipe)[]): Recipes {
  const out = { ...live } as Recipes;
  const rows = new Set<RecipeRow>([...(Object.keys(live) as RecipeRow[]), ...(Object.keys(sent) as RecipeRow[])]);
  for (const row of rows) {
    const from = sent[row];
    const base = live[row] ?? from;
    if (!base) continue;
    const next = { ...base };
    if (from) for (const k of keys) (next as Record<string, unknown>)[k] = from[k];
    out[row] = next;
  }
  return out;
}

function pick<T extends object, K extends keyof T>(o: T, keys: readonly K[]): Pick<T, K> {
  const out = {} as Pick<T, K>;
  for (const k of keys) out[k] = o[k];
  return out;
}

const isObject = (v: unknown): v is Record<string, unknown> =>
  !!v && typeof v === "object" && !Array.isArray(v);

/** Every slice the save wrote is in the server's answer (H-2). Only the
 *  MESITA-4454 slices can be missing: an older build dropped them. */
function carriesWrittenSlices(raw: unknown, keys: ReadonlySet<DiscoverySlice>): boolean {
  const params = isObject(raw) && isObject(raw.params) ? raw.params : {};
  if ((keys.has("lanes") || keys.has("feeds")) && !isObject(params.recipes)) return false;
  if (keys.has("feeds") && !isObject(params.mix)) return false;
  return true;
}

/** A Lanes or Feeds save's answer holds every lane: the build before
 *  MESITA-5162 knew only the twelve old rows and dropped Nearby, Popular
 *  and Premier; the build before MESITA-5176 knew one Premier row. Read on the raw answer, before `coerceConfig` fills a
 *  missing row with its default. */
function keepsEveryLane(raw: unknown): boolean {
  const params = isObject(raw) && isObject(raw.params) ? raw.params : {};
  const recipes = isObject(params.recipes) ? params.recipes : {};
  return RECIPE_ROWS.every((row) => {
    const r = recipes[row];
    return isObject(r) && typeof r.batch === "number" && Number.isFinite(r.batch);
  });
}

/**
 * Saves the slices named, laid over a fresh read. `expectedUpdatedAt` is the
 * stamp the page last saw and is required: it is always sent, null when the
 * page holds none, and the server answers that with 409 (MESITA-5631).
 */
export async function updateDiscoveryConfig(
  config: DiscoveryConfig,
  slices: DiscoverySlice[],
  expectedUpdatedAt: string | null,
): Promise<UpdateDiscoveryConfigResult> {
  const keys = new Set(slices);
  // Refused here, before any read or write, with the field's name and range
  // (MESITA-5693). The server refuses the same values with its own message.
  if (keys.has("social")) {
    const refused = socialLikesError(config.social);
    if (refused) return { ok: false, error: refused };
  }
  const live = await getDiscoveryConfig();
  if (!live.ok) return live;
  const next: DiscoveryConfig = {
    ...live.config,
    general: {
      ...(keys.has("general") ? config.general : live.config.general),
      ...(keys.has("scoreOverlay") ? { showScores: config.general.showScores } : null),
    },
    map: {
      ...live.config.map,
      ...(keys.has("mapDisplay") ? pick(config.map, MAP_DISPLAY_KEYS) : null),
      ...(keys.has("mapSize") ? pick(config.map, MAP_SIZE_KEYS) : null),
      ...(keys.has("mapFloors")
        ? { minRating: config.map.minRating, minReviews: config.map.minReviews }
        : null),
    },
    name: {
      fast: keys.has("nameFast") ? config.name.fast : live.config.name.fast,
      deep: keys.has("nameDeep") ? config.name.deep : live.config.name.deep,
      locations: keys.has("nameLocations")
        ? config.name.locations
        : live.config.name.locations,
      idleSec: keys.has("nameIdle") ? config.name.idleSec : live.config.name.idleSec,
      admin: keys.has("nameAdmin") ? config.name.admin : live.config.name.admin,
      popularityFloor: keys.has("nameFloor")
        ? config.name.popularityFloor
        : live.config.name.popularityFloor,
    },
    params: {
      ...live.config.params,
      recipes: (() => {
        let recipes = live.config.params.recipes;
        if (keys.has("lanes")) recipes = layRecipes(recipes, config.params.recipes, LANE_KEYS);
        return recipes;
      })(),
      ...(keys.has("feeds") ? { mix: config.params.mix } : null),
    },
    deep: keys.has("deep") ? config.deep : live.config.deep,
    chat: keys.has("chat") ? config.chat : live.config.chat,
    social: keys.has("social") ? config.social : live.config.social,
  };
  const r = await efInvoke<{ config: unknown; updatedAt: string | null }>(
    "admin-config-update",
    {
      section: "discovery",
      config: next,
      expectedUpdatedAt: expectedUpdatedAt || null,
    },
  );
  if (!r.ok) {
    if (r.status === 409 || r.code === "config_conflict") return { ok: false, error: CONFLICT };
    return { ok: false, error: r.error };
  }
  if (!carriesWrittenSlices(r.data.config, keys)) return { ok: false, error: OLDER_SERVER };
  if ((keys.has("lanes") || keys.has("feeds")) && !keepsEveryLane(r.data.config)) {
    return { ok: false, error: OLDER_SERVER_LANES };
  }
  return { ok: true, config: coerceConfig(r.data.config), updatedAt: r.data.updatedAt ?? null };
}
