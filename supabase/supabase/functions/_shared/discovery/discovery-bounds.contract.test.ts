// The admin's Discovery bounds and defaults twin the server's (MESITA-2338).
// apps/web-admin cannot import this package (Vercel's root is the app), so
// catalog.ts keeps its own copies; this pins them, so a server clamp and an
// admin field can never disagree on what a value may be.
import { assertEquals } from "jsr:@std/assert@1";
import { DEEP_LIMIT_MAX, DEEP_LIMIT_MIN, DEFAULT_DEEP } from "./discovery-config.ts";
import {
  NAME_POPULARITY_FLOOR_DEFAULT,
  NAME_POPULARITY_FLOOR_MAX,
  NAME_POPULARITY_FLOOR_MIN,
} from "./discovery-name-config.ts";
import {
  SIGNAL_PARAM_BOUNDS,
  DEFAULT_MIX,
  DEFAULT_RECIPES,
  MIX_BOUNDS,
  RECIPE_BOUNDS,
  RECIPE_ROWS,
} from "./discovery-recipes.ts";
import { POPULARITY_ROOT_DEFAULT } from "./pipeline-signals.ts";

const admin = await Deno.readTextFile(
  new URL("../../../../../apps/web-admin/src/app/(app)/filters-config/catalog.ts", import.meta.url),
);

function constant(name: string): number {
  const m = admin.match(new RegExp(`export const ${name} = ([0-9_.]+);`));
  if (!m) throw new Error(`catalog.ts has no ${name}`);
  return Number(m[1].replaceAll("_", ""));
}

Deno.test("Deep box bounds and defaults match the server", () => {
  assertEquals(constant("DEEP_LIMIT_MIN"), DEEP_LIMIT_MIN);
  assertEquals(constant("DEEP_LIMIT_MAX"), DEEP_LIMIT_MAX);
  const m = admin.match(/export const DEFAULT_DEEP: DeepConfig = \{ limit: (\d+), minSimilarity: ([0-9.]+) \};/);
  assertEquals(m ? { limit: Number(m[1]), minSimilarity: Number(m[2]) } : null, DEFAULT_DEEP);
});

Deno.test("the signal params match the server: the root (MESITA-3083)", () => {
  assertEquals(constant("POPULARITY_ROOT_MIN"), SIGNAL_PARAM_BOUNDS.root.min);
  assertEquals(constant("POPULARITY_ROOT_MAX"), SIGNAL_PARAM_BOUNDS.root.max);
  const m = admin.match(
    /const DEFAULT_SIGNAL_PARAMS: SignalParams = \{\s*popularity: \{ root: ([0-9_.]+) \},\s*recipes: DEFAULT_RECIPES,\s*mix: DEFAULT_MIX,\s*\};/,
  );
  const n = (i: number) => (m ? Number(m[i].replaceAll("_", "")) : null);
  assertEquals(n(1), POPULARITY_ROOT_DEFAULT);
});

Deno.test("the Minimum Popularity default matches the server, in the root's units (MESITA-3083)", () => {
  // On name since MESITA-3086.
  const m = admin.match(/const NAME_POPULARITY_FLOOR_DEFAULT = ([0-9.]+);/);
  assertEquals(m ? Number(m[1]) : null, NAME_POPULARITY_FLOOR_DEFAULT);
  assertEquals(constant("NAME_POPULARITY_FLOOR_MIN"), NAME_POPULARITY_FLOOR_MIN);
  assertEquals(constant("NAME_POPULARITY_FLOOR_MAX"), NAME_POPULARITY_FLOOR_MAX);
});

// MESITA-4454: the Ranking and Mixing cards' bounds and the recipe table.
Deno.test("Ranking and Mixing bounds, the recipe table and the mix defaults match the server (MESITA-4454)", () => {
  // halfKm and distanceExp reuse the Proximity constants pinned above.
  for (const [name, b] of [
    ["GOOGLE_EXP", RECIPE_BOUNDS.googleExp],
    ["STARS_EXP", RECIPE_BOUNDS.starsExp],
    ["FOURSQUARE_EXPONENT", RECIPE_BOUNDS.foursquareExponent],
    ["PREMIER_EXP", RECIPE_BOUNDS.premierExp],
    ["OFFERS_EXP", RECIPE_BOUNDS.offersExp],
    ["TIMING_EXP", RECIPE_BOUNDS.timingExp],
    ["LANE_BATCH", RECIPE_BOUNDS.batch],
    ["MIX_TEMPERATURE", MIX_BOUNDS.temperature],
    ["AD_EVERY", MIX_BOUNDS.adEvery],
    ["PREMIER_MULTIPLIER", MIX_BOUNDS.premierMultiplier],
  ] as const) {
    assertEquals(constant(`${name}_MIN`), b.min, name);
    assertEquals(constant(`${name}_MAX`), b.max, name);
  }
  assertEquals(RECIPE_BOUNDS.halfKm.min, constant("HALF_KM_MIN"));
  assertEquals(RECIPE_BOUNDS.distanceExp.max, constant("EXPONENT_MAX"));
  // Each bound's decimals, read from the admin's RECIPE_BOUNDS / MIX_BOUNDS.
  const decimals = (block: string, key: string) => {
    const body = admin.match(new RegExp(`export const ${block} = \\{([\\s\\S]*?)\\} as const;`));
    const m = body?.[1].match(new RegExp(`${key}: \\{[^}]*decimals: (\\d+) \\}`));
    return m ? Number(m[1]) : null;
  };
  for (const [key, b] of Object.entries(RECIPE_BOUNDS)) assertEquals(decimals("RECIPE_BOUNDS", key), b.decimals, key);
  for (const [key, b] of Object.entries(MIX_BOUNDS)) assertEquals(decimals("MIX_BOUNDS", key), b.decimals, key);
  // The recipe table, row by row, and the mix.
  const num = (v: string) => (v === "null" ? null : Number(v));
  for (const row of RECIPE_ROWS) {
    const m = admin.match(
      new RegExp(
        `  ${row}: \\{ halfKm: (null|[0-9.]+), distanceExp: (null|[0-9.]+), googleExp: ([0-9.]+), starsExp: ([0-9.]+), foursquareExponent: ([0-9.]+), premierExp: ([0-9.]+), offersExp: ([0-9.]+), timingExp: ([0-9.]+), batch: (null|[0-9]+) \\},`,
      ),
    );
    assertEquals(
      m ? {
        halfKm: num(m[1]),
        distanceExp: num(m[2]),
        googleExp: num(m[3]),
        starsExp: num(m[4]),
        foursquareExponent: num(m[5]),
        premierExp: num(m[6]),
        offersExp: num(m[7]),
        timingExp: num(m[8]),
        batch: num(m[9]),
      } : null,
      { ...DEFAULT_RECIPES[row], starsExp: DEFAULT_RECIPES[row].starsExp ?? null, timingExp: DEFAULT_RECIPES[row].timingExp ?? null, batch: DEFAULT_RECIPES[row].batch ?? null },
      row,
    );
  }
  const mix = admin.match(
    /export const DEFAULT_MIX: MixParams = \{\s*temperature: \{ nearby: ([0-9.]+), popular: ([0-9.]+) \},\s*adEvery: ([0-9]+),\s*premierMultiplier: ([0-9.]+),\s*\};/,
  );
  assertEquals(
    mix
      ? {
        temperature: { nearby: Number(mix[1]), popular: Number(mix[2]) },
        adEvery: Number(mix[3]),
        premierMultiplier: Number(mix[4]),
      }
      : null,
    DEFAULT_MIX,
  );
});
