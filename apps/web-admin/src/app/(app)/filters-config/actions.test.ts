// THE BUG THESE TESTS EXIST TO PREVENT (MESITA-1859, rewritten for the four
// pipeline boxes of MESITA-2327 and the five cards of MESITA-4454).
//
// Every card on Discovery seeds from the same config and saves only its own
// slices. A card that wrote a slice it does not own would mean the last Save
// wins and the rest is gone — silently, with a green "Saved" under it. It
// already happened once: three boxes all wrote the `map` slice. Live config
// data loss, so pinned here: nothing about a lost field fails a type check.
//
// `server` below stands in for admin-config-update: it lays the sent
// blob over the stored one the way `mergeDiscoveryWrite` does (top-level keys
// replace, `params`, `map` and `social` merge one level down), refuses a stale or
// missing `expectedUpdatedAt` with 409 `config_conflict` (MESITA-5631), and
// stamps every write. So every save here sends the stamp the page holds.

import { beforeEach, describe, expect, it, vi } from "vitest";

vi.mock("@/lib/supabase-ef", () => ({ efInvoke: vi.fn() }));

import { efInvoke } from "@/lib/supabase-ef";
import { getDiscoveryConfig, updateDiscoveryConfig } from "./actions";
import type { DiscoverySlice } from "./catalog";
import {
  coerceConfig,
  DEFAULT_CONFIG,
  DEFAULT_RECIPES,
  type DiscoveryConfig,
  LANE_KEYS,
  RECIPE_KEYS,
  RECIPE_ROWS,
} from "./catalog";
import { BOX_SLICES } from "./PipelineBoxes";

const mockInvoke = vi.mocked(efInvoke);
type Blob = Record<string, unknown>;
const rec = (v: unknown): Blob => (v && typeof v === "object" && !Array.isArray(v) ? (v as Blob) : {});

/** What the singleton holds before the save: the live keys, a retired key
 *  under each of params and map, and keys no build knows yet. */
function storedBlob(): Blob {
  const live = coerceConfig({ ...DEFAULT_CONFIG, chat: { prompt: "live prompt" } });
  return {
    ...live,
    params: { ...live.params, future: { knob: 1 } },
    map: { ...live.map, popularityRoot: 0.2, futureMap: true },
    filters: { requireReady: true, minRating: 3.5, minReviews: 0, maxDistanceKm: 0 },
    swipe: { radiusKm: 5, minReviews: 1 },
    engines: { swipe: { ranked: true } },
    weightsByMode: { map: { proximity: 0.5 } },
  };
}

/** A stand-in for the discovery section of the config EFs. */
function server(initial: Blob, opts: { olderBuild?: boolean; oldLanes?: boolean } = {}) {
  const state = { stored: initial, updatedAt: "2026-11-19T10:00:00.000Z", n: 0, sent: [] as Blob[] };
  mockInvoke.mockImplementation(async (fn: string, body: unknown) => {
    if (fn === "admin-config-get") {
      return { ok: true, status: 200, data: { config: state.stored, updatedAt: state.updatedAt } };
    }
    const b = body as { config: Blob; expectedUpdatedAt?: string | null };
    state.sent.push(b.config);
    if (b.expectedUpdatedAt !== state.updatedAt) {
      return {
        ok: false,
        status: 409,
        code: "config_conflict",
        fn,
        error: "config changed, reload",
        data: { ok: false, code: "config_conflict", error: "config changed, reload" },
      };
    }
    const s = state.stored;
    const merged: Blob = {
      ...s,
      ...b.config,
      params: { ...rec(s.params), ...rec(b.config.params) },
      map: { ...rec(s.map), ...rec(b.config.map) },
      social: { ...rec(s.social), ...rec(b.config.social) },
    };
    if (opts.olderBuild) {
      // An older build rebuilt `params` key by key and dropped what it did not know.
      const { recipes: _r, mix: _m, ...rest } = rec(merged.params);
      merged.params = rest;
    }
    if (opts.oldLanes) {
      // The Edge Function before MESITA-5162 knew only the twelve old rows.
      const recipes = { ...rec(rec(merged.params).recipes) };
      for (const row of ["nearby", "nearbyPremier", "popular", "popularPremier"]) delete recipes[row];
      merged.params = { ...rec(merged.params), recipes };
    }
    state.stored = merged;
    state.updatedAt = `2026-11-19T10:00:0${++state.n}.000Z`;
    return { ok: true, status: 200, data: { config: merged, updatedAt: state.updatedAt } };
  });
  return state;
}

/** A console copy with every card's fields edited at once. */
function editedEverywhere(live: DiscoveryConfig): DiscoveryConfig {
  return {
    ...live,
    params: {
      ...live.params,
      proximity: { halfKm: 8, exponent: 2 },
      popularity: { root: 0.5, starsPower: 4 },
      shuffle: { temperature: 1 },
      recipes: {
        ...live.params.recipes,
        nearby: { ...live.params.recipes.nearby, halfKm: 0.3, batch: 12 },
        popularPremier: { ...live.params.recipes.popularPremier, googleExp: 0.5, batch: 7 },
      },
      mix: { temperature: { nearby: 2, popular: 2 }, adEvery: 3, growthWeightCap: 0.5, premierMultiplier: 2.5 },
    },
    map: {
      ...live.map,
      popularityRoot: 0.5,
      placesShown: 77,
      dotsShown: 300,
      reloadIdleSec: 3,
      reloadMinViewportPct: 20,
      minRating: 4,
      catalogPageSize: 33,
    },
    name: {
      ...live.name,
      locations: !live.name.locations,
      idleSec: 2.5,
      deep: { ...live.name.deep, autoCount: 9 },
      admin: { ...live.name.admin, textCount: 3 },
      popularityFloor: 6,
    },
    general: {
      ...live.general,
      requireActive: !live.general.requireActive,
      showScores: !live.general.showScores,
    },
    deep: { limit: 9, minSimilarity: 0.3 },
    chat: { prompt: "Be brief." },
  };
}

const params = (b: Blob) => rec(b.params);
const map = (b: Blob) => rec(b.map);

beforeEach(() => {
  mockInvoke.mockReset();
});

// The slices each card's Save really sends, read from the cards themselves
// (MESITA-2338): a card that changes its slices changes what this proves.
const ALL_BOX_SLICES: DiscoverySlice[][] = Object.values(BOX_SLICES).map((s) => [...s]);

describe("no Save sends a retired top-level key (MESITA-2328, MESITA-2337, MESITA-2923)", () => {
  it.each(ALL_BOX_SLICES)("saving %s sends none of them", async (...slices) => {
    const srv = server(storedBlob());
    const live = coerceConfig(srv.stored);
    await updateDiscoveryConfig(editedEverywhere(live), slices, srv.updatedAt);
    const sent = srv.sent[0];
    expect(sent).toBeDefined();
    for (const dead of ["swipe", "engines", "weights", "weightsByMode", "filters", "catalog"]) {
      expect(sent).not.toHaveProperty(dead);
    }
  });
});

describe("each card writes its own slice and nothing else (MESITA-4454)", () => {
  it("Lanes writes every recipe key, the batch too, never the mix or the Map (MESITA-5151, MESITA-5262, MESITA-5276)", async () => {
    const srv = server(storedBlob());
    const before = coerceConfig(srv.stored);
    const edited = editedEverywhere(before);
    const r = await updateDiscoveryConfig(edited, [...BOX_SLICES.lanes], srv.updatedAt);
    expect(r.ok).toBe(true);
    const after = coerceConfig(srv.stored);
    for (const row of RECIPE_ROWS) {
      for (const k of LANE_KEYS) expect(after.params.recipes[row][k]).toEqual(edited.params.recipes[row][k]);
    }
    expect(after.params.recipes.nearby.halfKm).toBe(0.3);
    expect(after.params.mix).toEqual(before.params.mix);
    // The Map's pins and marks are Feeds' since MESITA-5276.
    expect(after.map).toEqual(before.map);
    expect({ ...after, params: { ...after.params, recipes: before.params.recipes } }).toEqual({
      ...before,
      params: { ...before.params, recipes: before.params.recipes },
    });
  });

  it("Memo's cards write the voice or the search, never each other's or Discovery's (MESITA-7173)", async () => {
    for (const [box, key] of [["memoVoice", "chat"], ["memoSearch", "deep"]] as const) {
      const srv = server(storedBlob());
      const before = coerceConfig(srv.stored);
      const edited = editedEverywhere(before);
      expect((await updateDiscoveryConfig(edited, [...BOX_SLICES[box]], srv.updatedAt)).ok).toBe(true);
      expect(coerceConfig(srv.stored)).toEqual({ ...before, [key]: edited[key] });
    }
  });

  it("Search bars writes the Popularity root, never the stars power or a recipe key (MESITA-6210)", async () => {
    const srv = server(storedBlob());
    const before = coerceConfig(srv.stored);
    const edited = editedEverywhere(before);
    const r = await updateDiscoveryConfig(edited, [...BOX_SLICES.searchbars], srv.updatedAt);
    expect(r.ok).toBe(true);
    const after = coerceConfig(srv.stored);
    expect(after.params.popularity).toEqual({ ...before.params.popularity, root: 0.5 });
    expect(after.params.recipes).toEqual(before.params.recipes);
    expect(after.params.mix).toEqual(before.params.mix);
  });

  it("Feeds writes the mix and the Map's pins and marks, never a recipe key or the reload timing (MESITA-5151, MESITA-5262, MESITA-5276)", async () => {
    const srv = server(storedBlob());
    const before = coerceConfig(srv.stored);
    const edited = editedEverywhere(before);
    const r = await updateDiscoveryConfig(edited, [...BOX_SLICES.feeds], srv.updatedAt);
    expect(r.ok).toBe(true);
    const after = coerceConfig(srv.stored);
    for (const row of RECIPE_ROWS) {
      for (const k of LANE_KEYS) expect(after.params.recipes[row][k]).toEqual(before.params.recipes[row][k]);
    }
    expect(after.params.recipes.popularPremier.batch).toBe(before.params.recipes.popularPremier.batch);
    expect(after.params.mix).toEqual(edited.params.mix);
    expect(after.map).toEqual({ ...before.map, placesShown: 77, dotsShown: 300 });
    expect({ ...after, map: before.map, params: { ...after.params, recipes: before.params.recipes, mix: before.params.mix } }).toEqual(before);
  });

  it("the Lanes keys cover every Recipe key once (MESITA-5151, MESITA-5262)", () => {
    expect([...LANE_KEYS].sort()).toEqual([...RECIPE_KEYS].sort());
    expect(Object.keys(DEFAULT_RECIPES.popular).sort()).toEqual([...RECIPE_KEYS].sort());
  });

  it.each([
    ["Lanes then Feeds", [BOX_SLICES.lanes, BOX_SLICES.feeds]],
    ["Feeds then Lanes", [BOX_SLICES.feeds, BOX_SLICES.lanes]],
  ])("%s on one page keeps both boxes' edits, with no conflict (MESITA-5151)", async (_label, order) => {
    const srv = server(storedBlob());
    const seed = coerceConfig(srv.stored);
    const edited = editedEverywhere(seed);
    let stamp: string | null = srv.updatedAt;
    for (const slices of order) {
      const r = await updateDiscoveryConfig(edited, [...slices], stamp);
      expect(r.ok).toBe(true);
      if (r.ok) stamp = r.updatedAt;
    }
    const after = coerceConfig(srv.stored);
    expect(after.params.recipes).toEqual(edited.params.recipes);
    expect(after.params.mix).toEqual(edited.params.mix);
  });

  it("Map display writes the reload timing only, never the pins, the page size, the floors or the root (MESITA-5267)", async () => {
    const srv = server(storedBlob());
    const before = coerceConfig(srv.stored);
    await updateDiscoveryConfig(editedEverywhere(before), [...BOX_SLICES.mapDisplay], srv.updatedAt);
    const after = coerceConfig(srv.stored);
    expect(after.map).toEqual({
      ...before.map,
      reloadIdleSec: 3,
      reloadMinViewportPct: 20,
    });
    expect({ ...after, map: before.map }).toEqual(before);
  });

  it.each([
    // Both write `map` (MESITA-5276: the pins and marks are Feeds').
    ["Feeds then Map display", [BOX_SLICES.feeds, BOX_SLICES.mapDisplay]],
    ["Map display then Feeds", [BOX_SLICES.mapDisplay, BOX_SLICES.feeds]],
  ])("%s keeps both cards' edits", async (_label, order) => {
    const srv = server(storedBlob());
    const seed = coerceConfig(srv.stored);
    // Both cards seeded from the same load; each saves its own edit.
    const edited = editedEverywhere(seed);
    let stamp: string | null = srv.updatedAt;
    for (const slices of order) {
      const r = await updateDiscoveryConfig(edited, [...slices], stamp);
      expect(r.ok).toBe(true);
      if (r.ok) stamp = r.updatedAt;
    }
    const after = coerceConfig(srv.stored);
    expect(after.map.placesShown).toBe(77);
    expect(after.map.dotsShown).toBe(300);
    expect(after.map.reloadIdleSec).toBe(3);
    expect(after.params.mix).toEqual(edited.params.mix);
  });
});

describe("unknown and retired keys survive every Save (H-2)", () => {
  // Lanes and Feeds send recipes and mix themselves; every other card
  // must keep them from an old-shape console copy.
  const others = ALL_BOX_SLICES.filter((s) => !s.includes("lanes") && !s.includes("feeds"));
  it.each(others)("saving %s from an old-shape copy keeps params.recipes, params.mix and the unknown keys", async (...slices) => {
    const srv = server(storedBlob());
    // An old-shape console copy: built before recipes and mix existed.
    const { recipes: _r, mix: _m, ...oldParams } = coerceConfig(srv.stored).params;
    const old = { ...editedEverywhere(coerceConfig(srv.stored)), params: oldParams } as unknown as DiscoveryConfig;
    const r = await updateDiscoveryConfig(old, slices, srv.updatedAt);
    expect(r.ok).toBe(true);
    expect(params(srv.stored).recipes).toEqual(DEFAULT_RECIPES);
    expect(params(srv.stored).mix).toEqual(DEFAULT_CONFIG.params.mix);
    expect(params(srv.stored).future).toEqual({ knob: 1 });
    expect(map(srv.stored).futureMap).toBe(true);
    // Retired keys wait for their migration (F8).
    expect(map(srv.stored).popularityRoot).toBe(0.2);
  });

  it("the sent blob carries the unknown keys too, so an older server keeps them", async () => {
    const srv = server(storedBlob());
    await updateDiscoveryConfig(editedEverywhere(coerceConfig(srv.stored)), [...BOX_SLICES.mapDisplay], srv.updatedAt);
    expect(params(srv.sent[0]).future).toEqual({ knob: 1 });
    expect(map(srv.sent[0]).futureMap).toBe(true);
    expect(params(srv.sent[0]).recipes).toEqual(DEFAULT_RECIPES);
  });
});

describe("a stale page and an older server are refused aloud (H-2, H-3)", () => {
  it("sends the page's stamp and surfaces a 409 as Config changed, reload", async () => {
    const srv = server(storedBlob());
    const seen = srv.updatedAt;
    const edited = editedEverywhere(coerceConfig(srv.stored));
    // Another tab saves first.
    await updateDiscoveryConfig(edited, [...BOX_SLICES.searchbars], seen);
    const r = await updateDiscoveryConfig(edited, [...BOX_SLICES.lanes], seen);
    expect(srv.sent.at(-1)).toBeDefined();
    expect(mockInvoke.mock.calls.at(-1)?.[1]).toMatchObject({ section: "discovery", expectedUpdatedAt: seen });
    expect(r).toEqual({ ok: false, error: "Config changed, reload" });
    expect(coerceConfig(srv.stored).params.recipes).toEqual(DEFAULT_RECIPES);
  });

  it("a page that holds no stamp still sends the field, is told to reload, and nothing is written (MESITA-5631)", async () => {
    const srv = server(storedBlob());
    const before = structuredClone(srv.stored);
    const edited = editedEverywhere(coerceConfig(srv.stored));
    for (const none of [null, ""]) {
      const r = await updateDiscoveryConfig(edited, [...BOX_SLICES.lanes], none);
      const sent = mockInvoke.mock.calls.at(-1);
      expect(sent?.[0]).toBe("admin-config-update");
      expect(sent?.[1]).toHaveProperty("expectedUpdatedAt", null);
      expect(r).toEqual({ ok: false, error: "Config changed, reload" });
    }
    expect(srv.stored).toEqual(before);
  });

  it("a stamp moved only by another card's save is taken from the fresh read when the card's slices still read as loaded (MESITA-6015)", async () => {
    const srv = server(storedBlob());
    const seen = srv.updatedAt;
    const loaded = coerceConfig(srv.stored);
    const edited = editedEverywhere(loaded);
    // Another tab saves the Searchbars card: the stamp moves, the lanes do not.
    expect((await updateDiscoveryConfig(edited, [...BOX_SLICES.searchbars], seen)).ok).toBe(true);
    const fresh = srv.updatedAt;
    expect(fresh).not.toBe(seen);
    const r = await updateDiscoveryConfig(edited, [...BOX_SLICES.lanes], seen, loaded);
    expect(r.ok).toBe(true);
    expect(mockInvoke.mock.calls.at(-1)?.[1]).toMatchObject({ section: "discovery", expectedUpdatedAt: fresh });
    expect(coerceConfig(srv.stored).params.recipes.nearby.halfKm).toBe(0.3);
  });

  it("a card whose own slices moved under it is sent on the old stamp and refused, and the other save stands (MESITA-6015)", async () => {
    const srv = server(storedBlob());
    const seen = srv.updatedAt;
    const loaded = coerceConfig(srv.stored);
    // Another tab saves a different Lanes value first.
    const theirs: DiscoveryConfig = {
      ...loaded,
      params: {
        ...loaded.params,
        recipes: { ...loaded.params.recipes, nearby: { ...loaded.params.recipes.nearby, halfKm: 0.7 } },
      },
    };
    expect((await updateDiscoveryConfig(theirs, [...BOX_SLICES.lanes], seen, loaded)).ok).toBe(true);
    const r = await updateDiscoveryConfig(editedEverywhere(loaded), [...BOX_SLICES.lanes], seen, loaded);
    expect(mockInvoke.mock.calls.at(-1)?.[1]).toMatchObject({ section: "discovery", expectedUpdatedAt: seen });
    expect(r).toEqual({ ok: false, error: "Config changed, reload" });
    expect(coerceConfig(srv.stored).params.recipes.nearby.halfKm).toBe(0.7);
  });

  it("a page with no stamp is never moved onto the fresh one, even with `loaded` (MESITA-6015)", async () => {
    const srv = server(storedBlob());
    const before = structuredClone(srv.stored);
    const loaded = coerceConfig(srv.stored);
    for (const none of [null, ""]) {
      const r = await updateDiscoveryConfig(editedEverywhere(loaded), [...BOX_SLICES.lanes], none, loaded);
      expect(mockInvoke.mock.calls.at(-1)?.[1]).toHaveProperty("expectedUpdatedAt", null);
      expect(r).toEqual({ ok: false, error: "Config changed, reload" });
    }
    expect(srv.stored).toEqual(before);
  });

  it("an answer without the written slice reads Saved by an older server, retry", async () => {
    const srv = server(storedBlob(), { olderBuild: true });
    const live = coerceConfig(storedBlob());
    for (const slices of [BOX_SLICES.lanes, BOX_SLICES.feeds]) {
      const r = await updateDiscoveryConfig(editedEverywhere(live), [...slices], srv.updatedAt);
      expect(r).toEqual({ ok: false, error: "Saved by an older server, retry" });
    }
    const r = await updateDiscoveryConfig(editedEverywhere(live), [...BOX_SLICES.mapDisplay], srv.updatedAt);
    expect(r.ok).toBe(true);
  });

  it("a Lanes or Feeds save answered without the three lanes says they need the new server (MESITA-5162)", async () => {
    const srv = server(storedBlob(), { oldLanes: true });
    const live = coerceConfig(storedBlob());
    const error = "The three lanes need the new server; retry in a few minutes";
    for (const slices of [BOX_SLICES.feeds, BOX_SLICES.lanes]) {
      expect(await updateDiscoveryConfig(editedEverywhere(live), [...slices], srv.updatedAt)).toEqual({ ok: false, error });
    }
    // The Map box writes no lane, so the same server takes it.
    const m = await updateDiscoveryConfig(editedEverywhere(live), [...BOX_SLICES.mapDisplay], srv.updatedAt);
    expect(m.ok).toBe(true);
  });
});

describe("the Name boxes", () => {
  it("nameLocations writes the switch and leaves the caps", async () => {
    const srv = server(storedBlob());
    const live = coerceConfig(srv.stored);
    await updateDiscoveryConfig(editedEverywhere(live), ["nameLocations"], srv.updatedAt);
    const after = coerceConfig(srv.stored);
    expect(after.name.locations).toBe(!live.name.locations);
    expect(after.name.deep).toEqual(live.name.deep);
    expect(after.name.idleSec).toBe(live.name.idleSec);
  });

  it("the Searchbars card writes both bars and not general, map or params but the Popularity root (MESITA-4463, MESITA-6210)", async () => {
    const srv = server(storedBlob());
    const live = coerceConfig(srv.stored);
    await updateDiscoveryConfig(editedEverywhere(live), [...BOX_SLICES.searchbars], srv.updatedAt);
    const after = coerceConfig(srv.stored);
    expect(after.name.idleSec).toBe(2.5);
    expect(after.name.deep.autoCount).toBe(9);
    expect(after.name.admin.textCount).toBe(3);
    expect(after.general).toEqual(live.general);
    expect(after.map).toEqual(live.map);
    expect(after.params).toEqual({ ...live.params, popularity: { ...live.params.popularity, root: 0.5 } });
  });

  it("Name by Admin writes its caps and nothing the guest's bar reads", async () => {
    const srv = server(storedBlob());
    const live = coerceConfig(srv.stored);
    await updateDiscoveryConfig(editedEverywhere(live), ["nameAdmin"], srv.updatedAt);
    const after = coerceConfig(srv.stored);
    expect(after.name.admin.textCount).toBe(3);
    expect(after.name.deep).toEqual(live.name.deep);
    expect(after.name.idleSec).toBe(live.name.idleSec);
    expect(after.general).toEqual(live.general);
  });

  it("the Score overlay card writes general.showScores and never requireActive (MESITA-4757)", async () => {
    const srv = server(storedBlob());
    const live = coerceConfig(srv.stored);
    await updateDiscoveryConfig(editedEverywhere(live), [...BOX_SLICES.scoreOverlay], srv.updatedAt);
    const after = coerceConfig(srv.stored);
    expect(after.general.showScores).toBe(!live.general.showScores);
    expect(after.general.requireActive).toBe(live.general.requireActive);
    expect(after.map).toEqual(live.map);
    expect(after.params).toEqual(live.params);
    expect(after.name).toEqual(live.name);
  });

});

describe("the cards' slices", () => {
  it("are the saving cards, each with its own slices, none shared; catalogPipeline is gone", () => {
    expect(Object.keys(BOX_SLICES)).toEqual(["searchbars", "lanes", "feeds", "mapDisplay", "social", "scoreOverlay", "memoVoice", "memoSearch"]);
    const all: string[] = Object.values(BOX_SLICES).flat();
    expect(new Set(all).size).toBe(all.length);
    expect(all).not.toContain("catalogPipeline");
    expect(all).not.toContain("mapPipeline");
  });
});

describe("the Social card saves the likes ranking parameters (MESITA-5693)", () => {
  const social = (b: Blob) => rec(b.social);

  it("Half-life 24 is read back as 24 after a reload, and the rest of `social` is unchanged", async () => {
    const srv = server({ ...storedBlob(), social: { latestEvents: 80, halfLifeHours: 48, followerCap: 5000, unknownFollowers: 7, feedHalfKm: 10, feedDistanceExp: 3, feedHalfLifeHours: 24 } });
    const live = coerceConfig(srv.stored);
    const r = await updateDiscoveryConfig(
      { ...editedEverywhere(live), social: { ...live.social, halfLifeHours: 24 } },
      [...BOX_SLICES.social],
      srv.updatedAt,
    );
    expect(r.ok).toBe(true);
    expect(social(srv.stored)).toEqual({ latestEvents: 80, halfLifeHours: 24, followerCap: 5000, unknownFollowers: 7, feedHalfKm: 10, feedDistanceExp: 3, feedHalfLifeHours: 24 });
    const reloaded = await getDiscoveryConfig();
    expect(reloaded.ok && reloaded.config.social).toEqual({
      latestEvents: 80,
      halfLifeHours: 24,
      followerCap: 5000,
      unknownFollowers: 7,
      feedHalfKm: 10,
      feedDistanceExp: 3,
      feedHalfLifeHours: 24,
    });
    // Nothing outside `social` moved.
    expect(coerceConfig(srv.stored).chat.prompt).toBe("live prompt");
    expect(coerceConfig(srv.stored).name.popularityFloor).toBe(live.name.popularityFloor);
  });

  it.each([
    [{ halfLifeHours: 0 }, "Half-life (hours) must be a whole number from 1 to 8760"],
    [{ halfLifeHours: 24.5 }, "Half-life (hours) must be a whole number from 1 to 8760"],
    [{ followerCap: 10_000_001 }, "Follower cap must be a whole number from 1 to 10000000"],
    [{ unknownFollowers: -1 }, "Followers when unknown must be a whole number from 0 to 100000"],
  ])("an out-of-range %o is refused before the save, with the range", async (patch, message) => {
    const srv = server(storedBlob());
    const live = coerceConfig(srv.stored);
    mockInvoke.mockClear();
    const r = await updateDiscoveryConfig({ ...live, social: { ...live.social, ...patch } }, [...BOX_SLICES.social], srv.updatedAt);
    expect(r).toEqual({ ok: false, error: message });
    expect(mockInvoke).not.toHaveBeenCalled();
  });

  it("a refusal from the server shows its message", async () => {
    const srv = server(storedBlob());
    const live = coerceConfig(srv.stored);
    mockInvoke.mockImplementation(async (fn: string) =>
      fn === "admin-config-get"
        ? { ok: true, status: 200, data: { config: srv.stored, updatedAt: srv.updatedAt } }
        : { ok: false, status: 400, code: null, fn, error: "social.halfLifeHours must be an integer 1-8760", data: null },
    );
    const r = await updateDiscoveryConfig(live, [...BOX_SLICES.social], srv.updatedAt);
    expect(r).toEqual({ ok: false, error: "social.halfLifeHours must be an integer 1-8760" });
  });

  it.each(Object.entries(BOX_SLICES).filter(([box]) => box !== "social"))(
    "the %s card leaves the likes parameters as stored",
    async (_box, slices) => {
      const stored = { latestEvents: 80, halfLifeHours: 12, followerCap: 5000, unknownFollowers: 7, feedHalfKm: 10, feedDistanceExp: 3, feedHalfLifeHours: 24 };
      const srv = server({ ...storedBlob(), social: stored });
      const live = coerceConfig(srv.stored);
      await updateDiscoveryConfig(
        {
          ...editedEverywhere(live),
          social: { ...live.social, latestEvents: 9, halfLifeHours: 99, followerCap: 9, unknownFollowers: 9 },
        },
        [...slices],
        srv.updatedAt,
      );
      expect(social(srv.stored)).toEqual(stored);
    },
  );
});

describe("Minimum Popularity lives on Name and only the Searchbars card writes it (MESITA-3086)", () => {
  it.each(Object.entries(BOX_SLICES))("the %s card", async (box, slices) => {
    const srv = server(storedBlob());
    const live = coerceConfig(srv.stored);
    await updateDiscoveryConfig(editedEverywhere(live), [...slices], srv.updatedAt);
    const want = box === "searchbars" ? 6 : live.name.popularityFloor;
    expect(coerceConfig(srv.stored).name.popularityFloor).toBe(want);
    // No card writes the Map's retired root any more.
    expect(map(srv.stored).popularityRoot).toBe(0.2);
  });
});
