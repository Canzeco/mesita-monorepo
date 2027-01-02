import { describe, expect, it } from "vitest";
import { existsSync, readFileSync } from "node:fs";
import { join } from "node:path";

import {
  coerceConfig,
  DEFAULT_CONFIG,
  DEFAULT_FEEDS,
  DEFAULT_GENERAL,
  DEFAULT_MAP,
  DEFAULT_NAME,
} from "./catalog";

// `app_config.discovery_config` as stored on 2026-10-18 (trimmed): the
// retired deck's keys beside the live ones. The EF twin pins the same blob.
const LIVE_BLOB = {
  swipe: { savedAt: null, radiusKm: 5, minReviews: 1, closingBufferMin: 30 },
  engines: { swipe: { ranked: true } },
  weights: { name: 1, timing: 1, proximity: 1, randomness: 0.35, mesita_level: 1 },
  params: {
    name: {},
    timing: { dawn: 0.55, openShare: 0.7, closedFloor: 0.2 },
    category: { miss: 0.1, exact: 1, family: 0.55 },
    proximity: { maxKm: 25, kneeKm: 1, missingGeo: 0.35 },
    popularity: { confidence: 60, floorRating: 3, priorRating: 4.2 },
    randomness: {},
  },
  filters: { minRating: 0, minReviews: 0, requireReady: true, maxDistanceKm: 0 },
  general: { minReviews: 0, requireActive: true },
  chat: { prompt: "Be Memo." },
};

describe("the Swipe deck's keys are gone (MESITA-2328)", () => {
  it("coerceConfig drops swipe, engines, weights and weightsByMode", () => {
    const cfg = coerceConfig({ ...LIVE_BLOB, weightsByMode: { swipe: { timing: 1.5 } } });
    for (const dead of ["swipe", "engines", "weights", "weightsByMode", "chat"]) {
      expect(cfg).not.toHaveProperty(dead);
    }
    expect(Object.keys(cfg).sort()).toEqual(Object.keys(DEFAULT_CONFIG).sort());
  });

  it("params keeps every typed key at its value, and an unknown key rides along untouched until a migration deletes it (H-2, MESITA-4454)", () => {
    expect(coerceConfig(LIVE_BLOB).params.feeds).toEqual(DEFAULT_FEEDS);
    const params = coerceConfig({
      params: {
        proximity: { maxKm: 30, halfDistanceKm: 6, radiusDivisor: 3 },
        balance: { proximity: 8 },
        modes: { popular: { proximity: 0.5 } },
      },
    }).params as unknown as Record<string, unknown>;
    // Unknown keys under params are kept as stored (the server keeps them too).
    expect(params.balance).toEqual({ proximity: 8 });
    expect(params.modes).toEqual({ popular: { proximity: 0.5 } });
  });

  it("map keeps its typed keys clamped and every other stored key as is (H-2, MESITA-4454)", () => {
    const m = coerceConfig({
      map: { googlePopular: 20, mesitaClosest: 20, catalogPlacesShown: 40, selectedFactor: 5, placesShown: 33 },
    }).map as unknown as Record<string, unknown>;
    for (const kept of ["googlePopular", "mesitaClosest", "catalogPlacesShown", "selectedFactor"]) {
      expect(kept in m).toBe(true);
    }
    expect(m.placesShown).toBe(33);
    // Most pins shown (MESITA-2713, MESITA-2909): whole, 1..200, default 50.
    expect(DEFAULT_MAP.placesShown).toBe(50);
    expect(coerceConfig({ map: { placesShown: 0 } }).map.placesShown).toBe(1);
    expect(coerceConfig({ map: { placesShown: 900 } }).map.placesShown).toBe(200);
    expect(coerceConfig({ map: { placesShown: 33.4 } }).map.placesShown).toBe(33);
  });

  it("filters go too: list-places' listed lanes were their last reader (MESITA-2337)", () => {
    expect(coerceConfig(LIVE_BLOB)).not.toHaveProperty("filters");
    expect(coerceConfig({ filters: { minRating: 4.26, minReviews: -5 } })).not.toHaveProperty(
      "filters",
    );
  });

  it("the Mode × Entity × Pool × Source twin is deleted, not parked", () => {
    for (const gone of ["discovery-matrix.ts", "source-floor-copy.ts"]) {
      expect(existsSync(join(__dirname, gone))).toBe(false);
    }
  });
});

describe("coerceConfig", () => {
  it("coerceConfig drops the rails engine's catalog section (MESITA-2923)", () => {
    expect(coerceConfig({ catalog: { seedCount: 99 } })).not.toHaveProperty("catalog");
  });

  it("coerceConfig defaults map on an old blob and clamps knobs", () => {
    expect(coerceConfig({ weights: {}, slotting: {} }).map).toEqual(DEFAULT_MAP);
    expect(
      coerceConfig({
        map: {
          supers: { restaurants: false },
        },
      }).map,
    ).toEqual({
      ...DEFAULT_MAP,
      supers: { restaurants: false },
    });
    // The live throttle (MESITA-2444): 1.5 s by default, the client's 0.5–10.
    expect(coerceConfig({}).map.reloadIdleSec).toBe(1.5);
    expect(coerceConfig({ map: { reloadIdleSec: 0.1 } }).map.reloadIdleSec).toBe(0.5);
    expect(coerceConfig({ map: { reloadIdleSec: 99 } }).map.reloadIdleSec).toBe(10);
    expect(coerceConfig({ map: { reloadIdleSec: 2.25 } }).map.reloadIdleSec).toBe(2.25);
    expect(coerceConfig({}).map.reloadMinViewportPct).toBe(15);
    expect(coerceConfig({ map: { reloadMinViewportPct: -4 } }).map.reloadMinViewportPct).toBe(0);
    expect(coerceConfig({ map: { reloadMinViewportPct: 99 } }).map.reloadMinViewportPct).toBe(50);
    expect(coerceConfig({ map: { reloadMinViewportPct: 12.26 } }).map.reloadMinViewportPct).toBe(12.3);
  });

  it("coerceConfig keeps social's seven keys; the retired engine's knobs drop (MESITA-2144, MESITA-4572, MESITA-7428)", () => {
    // The tentative Social engine's knobs had no reader. A blob that still
    // carries them comes back without them, so a whole-blob Save stops
    // writing them. Social holds the feed's ranking (MESITA-6938)
    // and its Batch Size (MESITA-7448); the likes preview's three numbers are retired
    // too (MESITA-7428).
    const cfg = coerceConfig({
      social: { seedCount: 6, generatedCount: 6, eventsPerRail: 8, minSeedEvents: 1, horizonDays: 14 },
    });
    expect(cfg.social).toEqual({ feedHalfFollowers: 1000, feedRelevanceExp: 1, feedHalfKm: 10, feedDistanceExp: 3, feedHalfLifeHours: 24, feedTimeExp: 2, batch: 20 });
    expect(coerceConfig({ social: { batch: 9999 } }).social.batch).toBe(200);
    expect(
      coerceConfig({ social: { latestEvents: 80, halfLifeHours: 24, followerCap: 5000, unknownFollowers: 0 } }).social,
    ).toEqual({ feedHalfFollowers: 1000, feedRelevanceExp: 1, feedHalfKm: 10, feedDistanceExp: 3, feedHalfLifeHours: 24, feedTimeExp: 2, batch: 20 });
  });

  it("coerceConfig drops the retired Search-bar family switches (MESITA-2767)", () => {
    expect(coerceConfig({ weights: {}, slotting: {} }).general).toEqual(DEFAULT_GENERAL);
    const name = coerceConfig({
      name: { fast: { count: 4, supers: { coffee: false } }, deep: { supers: { pizza: true } } },
    }).name;
    expect(name.fast).not.toHaveProperty("supers");
    expect(name.deep).not.toHaveProperty("supers");
  });


  it("coerceConfig defaults name Fast 5 and Deep 3+3; a stored mesitaCount is dropped (MESITA-2896)", () => {
    expect(coerceConfig({ weights: {}, slotting: {} }).name).toEqual(DEFAULT_NAME);
    expect(coerceConfig({ name: { fast: { count: 99 }, deep: { mesitaCount: -1 } } }).name)
      .toMatchObject({
        fast: { googleCount: 20, count: 20 },
        deep: {
          autoCount: 3,
          googleCount: 3,
        },
      });
    expect(
      coerceConfig({
        name: {
          deep: {
            autoCount: 5,
            googleCount: 1,
            mesitaCount: 10,
            partnerCount: 8,
          },
        },
      }).name.deep,
    ).toEqual({
      autoCount: 5,
      googleCount: 1,
    });
    expect(
      coerceConfig({ name: { admin: { autoCount: 2, textCount: 7, mesitaCount: 5, emptyQuery: false } } })
        .name.admin,
    ).toEqual({ autoCount: 2, textCount: 7, emptyQuery: false });
  });
});

describe("the feed table (MESITA-7432), the twin of normalizeSignalParams", () => {
  it("reads the defaults when absent, the old rows included; a stored number is clamped and rounded", () => {
    expect(coerceConfig({ params: { recipes: { pay: { batch: 3 } } } }).params.feeds).toEqual(DEFAULT_FEEDS);
    const { feeds } = coerceConfig({
      params: { feeds: { map: { distance: 2, halfKm: 500, premierEvery: 3.6 }, pay: { timing: "x", batch: 0 }, nearby: { batch: 7 } } },
    }).params;
    expect(feeds.map).toEqual({ ...DEFAULT_FEEDS.map, distance: 2, halfKm: 100, premierEvery: 4 });
    expect(feeds.pay).toEqual({ ...DEFAULT_FEEDS.pay, batch: 1 });
    expect(feeds).not.toHaveProperty("nearby");
  });

  it("an unknown key under params and map survives coerce and a round trip (H-2)", () => {
    const raw = {
      params: { future: { knob: 1 }, feeds: { proximity: { halfKm: 0.3 } } },
      map: { futureMap: true },
      future: { top: 1 },
    };
    const once = coerceConfig(raw);
    for (const cfg of [once, coerceConfig(once)]) {
      expect((cfg.params as unknown as Record<string, unknown>).future).toEqual({ knob: 1 });
      expect((cfg.map as unknown as Record<string, unknown>).futureMap).toBe(true);
      expect(cfg.params.feeds.proximity.halfKm).toBe(0.3);
      expect(cfg).not.toHaveProperty("future");
    }
  });

});

describe("Discovery page box order", () => {
  it("is ONE page, its cards in order, no subpages (MESITA-2327, MESITA-3828, MESITA-4454, MESITA-4463, MESITA-4694)", () => {
    const page = readFileSync(join(__dirname, "page.tsx"), "utf8");
    const nav = readFileSync(join(__dirname, "nav.ts"), "utf8");
    const nextConfig = readFileSync(
      join(__dirname, "../../../../next.config.ts"),
      "utf8",
    );
    const order = ["<FeedsBox", "<MapDisplayBox", "<SearchbarsBox", "<SocialDiscoveryBox"].map((tag) =>
      page.indexOf(tag),
    );
    expect(order.every((at) => at > -1)).toBe(true);
    expect([...order].sort((a, b) => a - b)).toEqual(order);
    expect(page).not.toContain("redirect(");
    for (const gone of ["layout.tsx", "modes", "signals", "discovery-route.tsx"]) {
      expect(existsSync(join(__dirname, gone))).toBe(false);
    }
    expect(nav).not.toContain("DISCOVERY_TABS");
    expect(nav).toContain('"/filters-config#s-name"');
    // Every retired subpage keeps an operator's bookmark alive, one hop.
    for (const old of ["modes", "signals", "sources", "matrix", "modules", "catalog", "chat"]) {
      expect(nextConfig).toContain(`"/filters-config/${old}"`);
    }
    expect(nextConfig).toContain('destination: "/filters-config"');
    expect(nextConfig).not.toMatch(/destination: "\/filters-config\/[a-z]/);
  });
});
