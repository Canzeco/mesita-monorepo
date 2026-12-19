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
  DEFAULT_FEEDS,
  type DiscoveryConfig,
} from "./catalog";
import { BOX_SLICES } from "./PipelineBoxes";

const mockInvoke = vi.mocked(efInvoke);
type Blob = Record<string, unknown>;
const rec = (v: unknown): Blob => (v && typeof v === "object" && !Array.isArray(v) ? (v as Blob) : {});

const OLD_RECIPES = { nearby: { halfKm: 0.5 } };
const OLD_MIX = { adEvery: 1 };

/** What the singleton holds before the save: the live keys, a retired key
 *  under each of params and map, and keys no build knows yet. */
function storedBlob(): Blob {
  const live = coerceConfig({ ...DEFAULT_CONFIG, chat: { prompt: "live prompt" } });
  return {
    ...live,
    // `recipes` and `mix` are the numbers before MESITA-7432: kept, unread.
    params: { ...live.params, future: { knob: 1 }, recipes: OLD_RECIPES, mix: OLD_MIX },
    map: { ...live.map, popularityRoot: 0.2, futureMap: true },
    filters: { requireReady: true, minRating: 3.5, minReviews: 0, maxDistanceKm: 0 },
    swipe: { radiusKm: 5, minReviews: 1 },
    engines: { swipe: { ranked: true } },
    weightsByMode: { map: { proximity: 0.5 } },
  };
}

/** A stand-in for the discovery section of the config EFs. */
function server(initial: Blob, opts: { olderBuild?: boolean } = {}) {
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
      const { feeds: _f, ...rest } = rec(merged.params);
      merged.params = rest;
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
      feeds: {
        ...live.params.feeds,
        proximity: { ...live.params.feeds.proximity, halfKm: 0.3, batch: 12 },
        pay: { ...live.params.feeds.pay, google: 0.5, premierEvery: 3 },
      },
    },
    map: {
      ...live.map,
      placesShown: 77,
      dotsShown: 300,
      reloadIdleSec: 3,
      reloadMinViewportPct: 20,
    },
    name: {
      ...live.name,
      locations: !live.name.locations,
      idleSec: 2.5,
      deep: { ...live.name.deep, autoCount: 9 },
      admin: { ...live.name.admin, textCount: 3 },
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
  it("Memo's cards write the voice or the search, never each other's or Discovery's (MESITA-7173)", async () => {
    for (const [box, key] of [["memoVoice", "chat"], ["memoSearch", "deep"]] as const) {
      const srv = server(storedBlob());
      const before = coerceConfig(srv.stored);
      const edited = editedEverywhere(before);
      expect((await updateDiscoveryConfig(edited, [...BOX_SLICES[box]], srv.updatedAt)).ok).toBe(true);
      expect(coerceConfig(srv.stored)).toEqual({ ...before, [key]: edited[key] });
    }
  });

  it("Feeds writes the whole table and nothing else (MESITA-7432)", async () => {
    const srv = server(storedBlob());
    const before = coerceConfig(srv.stored);
    const edited = editedEverywhere(before);
    const r = await updateDiscoveryConfig(edited, [...BOX_SLICES.feeds], srv.updatedAt);
    expect(r.ok).toBe(true);
    const after = coerceConfig(srv.stored);
    expect(after.params.feeds).toEqual(edited.params.feeds);
    expect({ ...after, params: { ...after.params, feeds: before.params.feeds } }).toEqual(before);
  });

  it("Map writes the pins, the marks and the reload timing, never a ranking number (MESITA-7432)", async () => {
    const srv = server(storedBlob());
    const before = coerceConfig(srv.stored);
    await updateDiscoveryConfig(editedEverywhere(before), [...BOX_SLICES.map], srv.updatedAt);
    const after = coerceConfig(srv.stored);
    expect(after.map).toEqual({ ...before.map, placesShown: 77, dotsShown: 300, reloadIdleSec: 3, reloadMinViewportPct: 20 });
    expect({ ...after, map: before.map }).toEqual(before);
  });

  it.each([
    ["Feeds then Map", [BOX_SLICES.feeds, BOX_SLICES.map]],
    ["Map then Feeds", [BOX_SLICES.map, BOX_SLICES.feeds]],
  ])("%s on one page keeps both cards' edits, with no conflict", async (_label, order) => {
    const srv = server(storedBlob());
    const edited = editedEverywhere(coerceConfig(srv.stored));
    let stamp: string | null = srv.updatedAt;
    for (const slices of order) {
      const r = await updateDiscoveryConfig(edited, [...slices], stamp);
      expect(r.ok).toBe(true);
      if (r.ok) stamp = r.updatedAt;
    }
    const after = coerceConfig(srv.stored);
    expect(after.map.placesShown).toBe(77);
    expect(after.map.reloadIdleSec).toBe(3);
    expect(after.params.feeds).toEqual(edited.params.feeds);
  });
});

describe("unknown and retired keys survive every Save (H-2)", () => {
  // Feeds sends its table itself; every other card must keep it from an
  // old-shape console copy.
  const others = ALL_BOX_SLICES.filter((s) => !s.includes("feeds"));
  it.each(others)("saving %s from an old-shape copy keeps params.feeds, the old rows and the unknown keys", async (...slices) => {
    const srv = server(storedBlob());
    // An old-shape console copy: built before the feed table existed.
    const { feeds: _f, ...oldParams } = coerceConfig(srv.stored).params;
    const old = { ...editedEverywhere(coerceConfig(srv.stored)), params: oldParams } as unknown as DiscoveryConfig;
    const r = await updateDiscoveryConfig(old, slices, srv.updatedAt);
    expect(r.ok).toBe(true);
    expect(params(srv.stored).feeds).toEqual(DEFAULT_FEEDS);
    expect(params(srv.stored).recipes).toEqual(OLD_RECIPES);
    expect(params(srv.stored).mix).toEqual(OLD_MIX);
    expect(params(srv.stored).future).toEqual({ knob: 1 });
    expect(map(srv.stored).futureMap).toBe(true);
    // Retired keys wait for their migration (F8).
    expect(map(srv.stored).popularityRoot).toBe(0.2);
  });

  it("the sent blob carries the unknown keys too, so an older server keeps them", async () => {
    const srv = server(storedBlob());
    await updateDiscoveryConfig(editedEverywhere(coerceConfig(srv.stored)), [...BOX_SLICES.map], srv.updatedAt);
    expect(params(srv.sent[0]).future).toEqual({ knob: 1 });
    expect(map(srv.sent[0]).futureMap).toBe(true);
    expect(params(srv.sent[0]).recipes).toEqual(OLD_RECIPES);
  });
});

describe("a stale page and an older server are refused aloud (H-2, H-3)", () => {
  it("sends the page's stamp and surfaces a 409 as Config changed, reload", async () => {
    const srv = server(storedBlob());
    const seen = srv.updatedAt;
    const edited = editedEverywhere(coerceConfig(srv.stored));
    // Another tab saves first.
    await updateDiscoveryConfig(edited, [...BOX_SLICES.searchbars], seen);
    const r = await updateDiscoveryConfig(edited, [...BOX_SLICES.feeds], seen);
    expect(srv.sent.at(-1)).toBeDefined();
    expect(mockInvoke.mock.calls.at(-1)?.[1]).toMatchObject({ section: "discovery", expectedUpdatedAt: seen });
    expect(r).toEqual({ ok: false, error: "Config changed, reload" });
    expect(coerceConfig(srv.stored).params.feeds).toEqual(DEFAULT_FEEDS);
  });

  it("a page that holds no stamp still sends the field, is told to reload, and nothing is written (MESITA-5631)", async () => {
    const srv = server(storedBlob());
    const before = structuredClone(srv.stored);
    const edited = editedEverywhere(coerceConfig(srv.stored));
    for (const none of [null, ""]) {
      const r = await updateDiscoveryConfig(edited, [...BOX_SLICES.feeds], none);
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
    // Another tab saves the Searchbars card: the stamp moves, the feeds do not.
    expect((await updateDiscoveryConfig(edited, [...BOX_SLICES.searchbars], seen)).ok).toBe(true);
    const fresh = srv.updatedAt;
    expect(fresh).not.toBe(seen);
    const r = await updateDiscoveryConfig(edited, [...BOX_SLICES.feeds], seen, loaded);
    expect(r.ok).toBe(true);
    expect(mockInvoke.mock.calls.at(-1)?.[1]).toMatchObject({ section: "discovery", expectedUpdatedAt: fresh });
    expect(coerceConfig(srv.stored).params.feeds.proximity.halfKm).toBe(0.3);
  });

  it("a card whose own slices moved under it is sent on the old stamp and refused, and the other save stands (MESITA-6015)", async () => {
    const srv = server(storedBlob());
    const seen = srv.updatedAt;
    const loaded = coerceConfig(srv.stored);
    // Another tab saves a different Feeds value first.
    const theirs: DiscoveryConfig = {
      ...loaded,
      params: {
        ...loaded.params,
        feeds: { ...loaded.params.feeds, proximity: { ...loaded.params.feeds.proximity, halfKm: 0.7 } },
      },
    };
    expect((await updateDiscoveryConfig(theirs, [...BOX_SLICES.feeds], seen, loaded)).ok).toBe(true);
    const r = await updateDiscoveryConfig(editedEverywhere(loaded), [...BOX_SLICES.feeds], seen, loaded);
    expect(mockInvoke.mock.calls.at(-1)?.[1]).toMatchObject({ section: "discovery", expectedUpdatedAt: seen });
    expect(r).toEqual({ ok: false, error: "Config changed, reload" });
    expect(coerceConfig(srv.stored).params.feeds.proximity.halfKm).toBe(0.7);
  });

  it("a page with no stamp is never moved onto the fresh one, even with `loaded` (MESITA-6015)", async () => {
    const srv = server(storedBlob());
    const before = structuredClone(srv.stored);
    const loaded = coerceConfig(srv.stored);
    for (const none of [null, ""]) {
      const r = await updateDiscoveryConfig(editedEverywhere(loaded), [...BOX_SLICES.feeds], none, loaded);
      expect(mockInvoke.mock.calls.at(-1)?.[1]).toHaveProperty("expectedUpdatedAt", null);
      expect(r).toEqual({ ok: false, error: "Config changed, reload" });
    }
    expect(srv.stored).toEqual(before);
  });

  it("an answer without the written slice reads Saved by an older server, retry", async () => {
    const srv = server(storedBlob(), { olderBuild: true });
    const live = coerceConfig(storedBlob());
    const refused = await updateDiscoveryConfig(editedEverywhere(live), [...BOX_SLICES.feeds], srv.updatedAt);
    expect(refused).toEqual({ ok: false, error: "Saved by an older server, retry" });
    const r = await updateDiscoveryConfig(editedEverywhere(live), [...BOX_SLICES.map], srv.updatedAt);
    expect(r.ok).toBe(true);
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

  it("the Searchbars card writes both bars and not general, map or params (MESITA-4463)", async () => {
    const srv = server(storedBlob());
    const live = coerceConfig(srv.stored);
    await updateDiscoveryConfig(editedEverywhere(live), [...BOX_SLICES.searchbars], srv.updatedAt);
    const after = coerceConfig(srv.stored);
    expect(after.name.idleSec).toBe(2.5);
    expect(after.name.deep.autoCount).toBe(9);
    expect(after.name.admin.textCount).toBe(3);
    expect(after.general).toEqual(live.general);
    expect(after.map).toEqual(live.map);
    expect(after.params).toEqual(live.params);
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

});

describe("the cards' slices", () => {
  it("are the saving cards, each with its own slices, none shared; catalogPipeline is gone", () => {
    expect(Object.keys(BOX_SLICES)).toEqual(["searchbars", "feeds", "map", "social", "memoVoice", "memoSearch"]);
    const all: string[] = Object.values(BOX_SLICES).flat();
    expect(new Set(all).size).toBe(all.length);
    expect(all).not.toContain("catalogPipeline");
    expect(all).not.toContain("mapPipeline");
  });
});

describe("the Social card saves the feed's ranking (MESITA-6938)", () => {
  const social = (b: Blob) => rec(b.social);

  it("a Half Time of 48 is read back as 48 after a reload, and the rest of `social` is unchanged", async () => {
    const srv = server({ ...storedBlob(), social: { feedHalfFollowers: 1000, feedRelevanceExp: 2, feedHalfKm: 10, feedDistanceExp: 3, feedHalfLifeHours: 24, feedTimeExp: 2, batch: 80 } });
    const live = coerceConfig(srv.stored);
    const r = await updateDiscoveryConfig(
      { ...editedEverywhere(live), social: { ...live.social, feedHalfLifeHours: 48 } },
      [...BOX_SLICES.social],
      srv.updatedAt,
    );
    expect(r.ok).toBe(true);
    expect(social(srv.stored)).toEqual({ feedHalfFollowers: 1000, feedRelevanceExp: 2, feedHalfKm: 10, feedDistanceExp: 3, feedHalfLifeHours: 48, feedTimeExp: 2, batch: 80 });
    const reloaded = await getDiscoveryConfig();
    expect(reloaded.ok && reloaded.config.social).toEqual({
      feedHalfFollowers: 1000,
      feedRelevanceExp: 2,
      feedHalfKm: 10,
      feedDistanceExp: 3,
      feedHalfLifeHours: 48,
      feedTimeExp: 2,
      batch: 80,
    });
    // Nothing outside `social` moved.
    expect(coerceConfig(srv.stored).chat.prompt).toBe("live prompt");
    expect(coerceConfig(srv.stored).name).toEqual(live.name);
  });

  it.each([
    [{ feedHalfLifeHours: 0 }, "Half Time (h) must be a whole number from 1 to 8760"],
    [{ feedHalfLifeHours: 24.5 }, "Half Time (h) must be a whole number from 1 to 8760"],
    [{ feedHalfKm: 101 }, "Half Distance (km) must be from 0.1 to 100, at most 2 decimals"],
    [{ batch: 201 }, "Batch Size must be a whole number from 1 to 200"],
    [{ feedDistanceExp: -1 }, "Distance Exponent must be from 0 to 10, at most 1 decimal"],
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
        : { ok: false, status: 400, code: null, fn, error: "social.feedHalfLifeHours must be an integer 1-8760", data: null },
    );
    const r = await updateDiscoveryConfig(live, [...BOX_SLICES.social], srv.updatedAt);
    expect(r).toEqual({ ok: false, error: "social.feedHalfLifeHours must be an integer 1-8760" });
  });

  it.each(Object.entries(BOX_SLICES).filter(([box]) => box !== "social"))(
    "the %s card leaves the Social numbers as stored",
    async (_box, slices) => {
      const stored = { feedHalfFollowers: 1000, feedRelevanceExp: 2, feedHalfKm: 10, feedDistanceExp: 3, feedHalfLifeHours: 24, feedTimeExp: 2, batch: 80 };
      const srv = server({ ...storedBlob(), social: stored });
      const live = coerceConfig(srv.stored);
      await updateDiscoveryConfig(
        {
          ...editedEverywhere(live),
          social: { ...live.social, feedRelevanceExp: 9, feedHalfKm: 9, feedDistanceExp: 9, feedHalfLifeHours: 99, batch: 9 },
        },
        [...slices],
        srv.updatedAt,
      );
      expect(social(srv.stored)).toEqual(stored);
    },
  );
});
