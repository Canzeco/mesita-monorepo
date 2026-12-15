// The Map ranks its box in SQL (`map_rank_lanes`, MESITA-6206), keeps the
// top, then reads only those cards (MESITA-2950).
// The Catalog ranks in SQL (`catalog_rank_lanes`, MESITA-3059, MESITA-4454)
// and reads only its first page's cards; `order` carries every ranked id
// (MESITA-3057), the lanes merged and every weave shuffled (MESITA-5170). A fake
// PostgREST builder and a fake rank stand in for the database.
import { assert, assertEquals, assertRejects } from "jsr:@std/assert@1";
import { CATALOG_ORDER_CAP, selectCatalogPool } from "./catalog-pool.ts";
import { catalogRankLanesArgs } from "./rank-lanes-sql.ts";
import { type CatalogRankRpc, CatalogReadError, type PoolBuilder } from "./area-read.ts";
import type { PoolRow } from "./area-pool-shape.ts";
import { mapRankLimit, resolveAreaLocation, selectMapPool } from "./area-pipeline.ts";
import { DISCOVERY_DEFAULTS } from "./discovery-config.ts";
import { PREMIER_FACTOR } from "../premier/boost.ts";
import { readRankMode, readSeedPoint, readShuffleSeed } from "./catalog-request.ts";
import { shuffleWeaves } from "./pipeline-signals-weave.ts";

const CENTER = { lat: 25.67, lng: -100.3 };
const CARDS = "id,name,lat,lng";

/** Zero-padded ids sort like the uuids Postgres orders by. */
const pid = (n: number) => `p${String(n).padStart(5, "0")}`;

function row(n: number, over: Record<string, unknown> = {}): PoolRow {
  return {
    id: pid(n),
    name: `Place ${n}`,
    lat: CENTER.lat,
    lng: CENTER.lng,
    google_stars_overall: 4,
    google_review_count: 10,
    family_keys: ["dinner"],
    boost_tier: 0,
    ...over,
  } as PoolRow;
}

type Fail = { pass: 1 | 2; at: number };

/** Every read this fake served, in order. */
type Seen = { columns: string; gt: string | null; in: string[] | null; limit: number; bbox: boolean };

function fakeRead(rows: PoolRow[], opts: { fail?: Fail; dropFromCards?: string[] } = {}) {
  const sorted = [...rows].sort((a, b) => String(a.id).localeCompare(String(b.id)));
  const seen: Seen[] = [];
  let scanPage = 0;
  let cardChunk = 0;
  const read = (columns: string): PoolBuilder => {
    const s: Seen = { columns, gt: null, in: null, limit: 0, bbox: false };
    const b = {
      eq: () => b,
      gte: () => {
        s.bbox = true;
        return b;
      },
      lte: () => b,
      or: () => b,
      not: () => b,
      overlaps: () => b,
      order: () => b,
      gt: (_col: string, val: unknown) => {
        s.gt = String(val);
        return b;
      },
      in: (_col: string, vals: readonly unknown[]) => {
        s.in = vals.map(String);
        return b;
      },
      limit: (n: number) => {
        s.limit = n;
        seen.push(s);
        const pass = columns.startsWith(CARDS) ? 2 : 1;
        const at = pass === 1 ? scanPage++ : cardChunk++;
        if (opts.fail && opts.fail.pass === pass && opts.fail.at === at) {
          return Promise.resolve({ data: null, error: { message: "boom: relation detail", code: "57014" } });
        }
        let out = sorted;
        if (s.gt !== null) out = out.filter((r) => String(r.id) > s.gt!);
        if (s.in !== null) {
          const want = new Set(s.in.filter((id) => !(opts.dropFromCards ?? []).includes(id)));
          out = out.filter((r) => want.has(String(r.id)));
        }
        return Promise.resolve({ data: out.slice(0, n), error: null });
      },
    } as unknown as PoolBuilder;
    return b;
  };
  return { read, seen };
}

const wire = (rows: unknown[]) => rows as PoolRow[];

/** A fake `catalog_rank_lanes`: answers this order and `premier`, or an
 *  error, and records its arguments. */
function fakeRank(order: string[], opts: { fail?: boolean; read?: number; premier?: string[] } = {}) {
  const lanesCalls: Record<string, unknown>[] = [];
  const fail = { data: null, error: { message: "boom: relation detail", code: "57014" } };
  const rankLanes: CatalogRankRpc = (args) => {
    lanesCalls.push(args);
    return Promise.resolve(
      opts.fail ? fail : {
        data: {
          read: opts.read ?? order.length,
          // Popular's close ranking (the Nearby Organic row, 0.1 km) comes
          // back empty, so its "both" lane is empty and the feed is the
          // Popular lane alone, as these tests assume (MESITA-4548).
          ids: (args.p_config as { organic: { halfKm: number } }).organic.halfKm === 0.1 ? [] : order,
          premier: opts.premier ?? [],
          inorganic_total: (opts.premier ?? []).length + 2,
        },
        error: null,
      },
    );
  };
  return { rankLanes, lanesCalls };
}

function pool(
  rows: PoolRow[],
  order: string[],
  opts: Parameters<typeof fakeRead>[1] & {
    pageSize?: number;
    failRank?: boolean;
    temperature?: number;
    premier?: string[];
    adEvery?: number;
    seed?: number;
  } = {},
) {
  const fake = fakeRead(rows, opts);
  const ranker = fakeRank(order, { fail: opts.failRank, premier: opts.premier });
  // The shuffle is off unless a test asks for it (MESITA-4153), so the
  // fake rank's order is the order the pool keeps.
  const t = opts.temperature ?? 0;
  const cfg = {
    ...DISCOVERY_DEFAULTS,
    params: {
      ...DISCOVERY_DEFAULTS.params,
      mix: {
        ...DISCOVERY_DEFAULTS.params.mix,
        temperature: { nearby: t, popular: t },
        adEvery: opts.adEvery ?? 1,
      },
      // The first page is the first weave (MESITA-4517): the Places
      // Organic lane's batch stands in for the old page size. Every Home
      // rank reads the Places lanes while Home is one list (MESITA-6958).
      recipes: {
        ...DISCOVERY_DEFAULTS.params.recipes,
        places: {
          ...DISCOVERY_DEFAULTS.params.recipes.places,
          batch: opts.pageSize ?? 100,
        },
      },
    },
  };
  const run = selectCatalogPool({
    rankLanes: ranker.rankLanes,
    read: fake.read,
    cfg,
    mode: "popular",
    seed: opts.seed ?? 7,
    location: resolveAreaLocation(CENTER, null),
    families: [],
    cardColumns: CARDS,
    wire,
  });
  return { run, seen: fake.seen, lanesCalls: ranker.lanesCalls };
}

Deno.test("the Catalog never walks: one SQL rank, then only the first page's cards (MESITA-3059)", async () => {
  // 1,250 places, past any page; the SQL order is the answer's order.
  const rows = Array.from({ length: 1250 }, (_, i) => row(i, { google_review_count: 10 + i }));
  const order = rows.map((r) => r.id).reverse();
  const { run, seen, lanesCalls } = pool(rows, order, { pageSize: 100 });
  const out = await run;
  // Popular is one lane (MESITA-5030).
  assertEquals(lanesCalls.length, 1);
  // No scoring-column walk at all, so no 10,000-row cap: card reads only.
  assertEquals(seen.every((s) => s.columns.startsWith(CARDS)), true);
  const asked = seen.filter((s) => s.columns.startsWith(CARDS)).flatMap((s) => s.in ?? []);
  assertEquals(asked, order.slice(0, 100));
  assertEquals(out.order, order.slice(0, CATALOG_ORDER_CAP));
  assertEquals(out.summary.capped, true);
  assertEquals(out.places.map((p) => p.id), order.slice(0, 100));
  // Each card carries its breakdown, scored from the same point.
  // The Places Organic row's half distance (MESITA-4454, MESITA-6958).
  assertEquals(out.places[0].area.halfKm, 3);
  assertEquals(out.places[0].name, "Place 1249");
  assertEquals(
    [out.summary.read, out.summary.total, out.summary.returned, out.summary.chunks, out.summary.missing],
    [1250, 1250, 100, 1, 0],
  );
  assertEquals(out.summary.surface, "catalog");
});

Deno.test("catalog_rank_lanes' arguments are the mode's two recipe rows, the gates and the mix (MESITA-4454)", () => {
  const cfg = DISCOVERY_DEFAULTS;
  const near = catalogRankLanesArgs(cfg, resolveAreaLocation(CENTER, null), ["dinner"], "nearby");
  assertEquals([near.p_lat, near.p_lng], [CENTER.lat, CENTER.lng]);
  const c = near.p_config;
  assertEquals([c.premier1, c.premier2], [PREMIER_FACTOR[1], PREMIER_FACTOR[2]]);
  assertEquals(near.p_families, ["dinner"]);
  assert((near.p_known_families as string[]).includes("dinner"));
  assertEquals((near.p_known_families as string[]).includes("undefined"), false);
  assertEquals(near.p_require_active, cfg.general.requireActive);
  // One Home list (MESITA-6958): Nearby, Popular and no mode all send the Places pair.
  const o = cfg.params.recipes.places;
  const i = cfg.params.recipes.placesPremier;
  assertEquals(
    [c.organic.halfKm, c.organic.distanceExp, c.organic.googleExp, c.organic.premierExp],
    [o.halfKm, o.distanceExp, o.googleExp, 0],
  );
  assertEquals(
    [c.ad.halfKm, c.ad.distanceExp, c.ad.googleExp, c.ad.premierExp],
    [i.halfKm, i.distanceExp, i.googleExp, i.premierExp],
  );
  assertEquals(
    [c.organic.foursquareExponent, c.ad.foursquareExponent],
    [o.foursquareExponent, i.foursquareExponent],
  );
  assertEquals([c.organic.offersExp, c.ad.offersExp], [o.offersExp, i.offersExp]);
  // One jsonb, not 25 numbers (MESITA-5454): no positional recipe argument is sent.
  assertEquals(Object.keys(near).sort(), ["p_config", "p_families", "p_known_families", "p_lat", "p_lng", "p_require_active"]);
  // No ad floor since MESITA-5029: none is sent.
  assert(!("p_ad_floor" in near));
  // No repeat penalty since MESITA-4463: no mode sends one.
  assert(!("p_repeat" in near));
  const popular = catalogRankLanesArgs(cfg, resolveAreaLocation(null, null), [], "popular");
  assertEquals([popular.p_lat, popular.p_lng], [null, null]);
  assert(!("p_repeat" in popular));
  assertEquals(popular.p_config.organic, near.p_config.organic);
  assertEquals(popular.p_config.ad, near.p_config.ad);
  // A named organic row ranks with that row (MESITA-5162).
  assertEquals(
    catalogRankLanesArgs(cfg, resolveAreaLocation(CENTER, null), ["tacos"], "nearby", "popular")
      .p_config.organic.halfKm,
    cfg.params.recipes.popular.halfKm,
  );
});

Deno.test("the shuffle after the merge: same ids, a new first page", async () => {
  const rows = Array.from({ length: 60 }, (_, i) => row(i));
  const order = rows.map((r) => r.id);
  const hot = await pool(rows, order, { temperature: 5 }).run;
  assertEquals([...hot.order].sort(), [...order].sort());
  assert(hot.order.join() !== order.join(), "a temperature of 5 kept the sort exactly");
  const cold = await pool(rows, order, { temperature: 0 }).run;
  assertEquals(cold.order, order);
  // Same seed, same order; every weave is a permutation of itself (MESITA-5170).
  const again = await pool(rows, order, { temperature: 5 }).run;
  assertEquals(again.order, hot.order);
  const paged = await pool(rows, order, { temperature: 5, pageSize: 20 }).run;
  // Temperature 0 is the woven order unshuffled: the reference per weave.
  const woven = (await pool(rows, order, { temperature: 0, pageSize: 20 }).run).order;
  assertEquals(paged.weaves, (await pool(rows, order, { temperature: 0, pageSize: 20 }).run).weaves);
  // Popular's first-screen pool is its first 3 weaves, one group; every weave
  // after it is a permutation of itself.
  const groups = [paged.weaves.slice(0, 3).reduce((a, b) => a + b, 0), ...paged.weaves.slice(3)];
  let at = 0;
  for (const len of groups) {
    assertEquals([...paged.order.slice(at, at + len)].sort(), [...woven.slice(at, at + len)].sort(), `group at ${at}`);
    at += len;
  }
  const first = paged.weaves[0];
  assert(paged.order.slice(first).join() !== woven.slice(first).join(), "the weaves after the first were not shuffled");
  // preShuffle: each first-page id's merged rank before the shuffle.
  assertEquals(Object.keys(paged.preShuffle).length, 20);
  for (const [id, rank] of Object.entries(paged.preShuffle)) assertEquals(order[rank - 1], id);
});

Deno.test("the lanes merge: ad slots carry adIds over the whole order, the ad cards wear `ad` (MESITA-4454)", async () => {
  const rows = Array.from({ length: 30 }, (_, i) => row(i, i === 25 || i === 28 ? { boost_tier: 2 } : {}));
  const organic = rows.map((r) => r.id);
  const premier = [pid(28), pid(25)];
  const { run, lanesCalls } = pool(rows, organic, { premier, pageSize: 10 });
  const out = await run;
  // Popular is one lane (MESITA-5030).
  assertEquals(lanesCalls.length, 1);
  assertEquals(out.order.slice(0, 5), [pid(0), pid(28), pid(1), pid(25), pid(2)]);
  assertEquals(out.order.length, 30);
  assertEquals(new Set(out.order).size, 30);
  assertEquals(out.adIds, premier);
  // Every ad-slot id on the page is marked, and nothing else is.
  assertEquals(out.places.filter((p) => p.ad).map((p) => p.id), premier);
  assertEquals(out.summary.ads, 2);
  assertEquals(out.lanes, {
    organic: 30,
    premier: 2,
    inorganicTotal: 4,
    adsFirstPage: 2,
    byLane: { places: 28, placesPremier: 2 },
  });
  // adEvery 0: no ad slots at all.
  const off = await pool(rows, organic, { premier, adEvery: 0 }).run;
  assertEquals([off.adIds, off.order], [[], organic]);
});

Deno.test("rankMode: absent is popular; family and anything else are refused (DX-c, MESITA-5181)", () => {
  assertEquals(readRankMode(undefined), { ok: true, rankMode: "popular" });
  assertEquals(readRankMode(null), { ok: true, rankMode: "popular" });
  for (const m of ["nearby", "popular"] as const) assertEquals(readRankMode(m), { ok: true, rankMode: m });
  // An old phone build asking Home Family gets a 400, not a silent remap.
  for (const bad of ["family", "near", "all", "Nearby", "", 1, {}]) assertEquals(readRankMode(bad), { ok: false, got: bad });
});

Deno.test("shuffleSeed: an integer 0…2^32 − 1, 0 included; absent draws one (L-4)", () => {
  assertEquals(readShuffleSeed(0), { ok: true, seed: 0, sent: true });
  assertEquals(readShuffleSeed(4294967295), { ok: true, seed: 4294967295, sent: true });
  assertEquals(readShuffleSeed(undefined, () => 42), { ok: true, seed: 42, sent: false });
  for (const bad of [-1, 4294967296, 1.5, "7", Number.NaN]) assertEquals(readShuffleSeed(bad).ok, false, String(bad));
  // The seed's point is a valid pair or nothing.
  assertEquals(readSeedPoint({ seedLat: 25.6, seedLng: -100.3 }), { lat: 25.6, lng: -100.3 });
  assertEquals(readSeedPoint({ seedLat: 25.6 }), null);
  assertEquals(readSeedPoint({ seedLat: 99, seedLng: 0 }), null);
});

Deno.test("list-catalog: every refusal is a 400 with its code before any read (MESITA-4454)", async () => {
  const src = await Deno.readTextFile(new URL("../../consumer-catalog-list/index.ts", import.meta.url)) +
    await Deno.readTextFile(new URL("./catalog-list.ts", import.meta.url));
  const firstRead = src.indexOf("loadDiscoveryConfigWithMeta(admin)");
  for (const code of ["rank_mode_invalid", "shuffle_seed_invalid", "location_required"]) {
    const at = src.indexOf(`"${code}"`);
    assert(at > 0 && at < firstRead, `${code} is refused before the config read`);
  }
  // Every rank needs a point; a fill never does (MESITA-4542).
  assert(src.includes("send lat/lng: every rank needs a point"));
  assert(src.includes("if (fill === null && center === null) {"));
  // The rank answers the lanes' contract.
  for (const key of ["adIds: pool.adIds", "lanes: true", "preShuffle: pool.preShuffle", "seed: seeded.seed", "updatedAt: loaded.updatedAt"]) {
    assert(src.includes(key), key);
  }
  // The rank goes through the lanes.
  assert(src.includes('admin.rpc("catalog_rank_lanes", args)'));
});

Deno.test("a kept id pass 2 does not return is skipped and counted, never backfilled", async () => {
  const rows = Array.from({ length: 150 }, (_, i) => row(i));
  const order = rows.map((r) => r.id);
  const { run } = pool(rows, order, { dropFromCards: [pid(0)] });
  const { places, summary } = await run;
  assertEquals(places.length, 99);
  assertEquals(summary.missing, 1);
  assertEquals(places.some((p) => p.id === pid(0)), false);
});

Deno.test("a failed read names its pass and its page or chunk", async () => {
  const rows = Array.from({ length: 450 }, (_, i) => row(i));
  const order = rows.map((r) => r.id);
  const scan = await assertRejects(() => pool(rows, order, { failRank: true }).run, CatalogReadError);
  assertEquals([scan.pass, scan.at, scan.pgCode], [1, 0, "57014"]);
  const card = await assertRejects(
    () => pool(rows, order, { pageSize: 450, fail: { pass: 2, at: 2 } }).run,
    CatalogReadError,
  );
  assertEquals([card.pass, card.at], [2, 2]);
});

Deno.test("catalog order stops at 1,000 ids and the summary says it was capped (MESITA-4462)", async () => {
  const organic = Array.from({ length: 600 }, (_, i) => pid(i));
  const premier = Array.from({ length: 600 }, (_, i) => pid(1000 + i));
  const out = await pool([], organic, { pageSize: 0, premier, adEvery: 1 }).run;
  assertEquals(out.order.length, CATALOG_ORDER_CAP);
  assertEquals(out.summary.capped, true);
  assertEquals(out.summary.total, 1200);
  assertEquals(out.summary.ranked, 1200);
  assert(out.adIds.every((id) => out.order.includes(id)));
  assert(out.adIds.length < premier.length);
  const short = await pool([row(0)], [pid(0)], { pageSize: 1 }).run;
  assertEquals(short.summary.capped, false);
  assertEquals(short.order, [pid(0)]);
});

Deno.test("an empty catalog ranks once and reads no cards", async () => {
  const { run, seen } = pool([], []);
  const { places, summary, order } = await run;
  assertEquals([places, order], [[], []]);
  assertEquals(summary.chunks, 0);
  assertEquals(seen.length, 0);
});

Deno.test("list-catalog: a pass-2 error is a 502 with the code and no PostgREST text", async () => {
  const src = await Deno.readTextFile(new URL("../../consumer-catalog-list/index.ts", import.meta.url)) +
    await Deno.readTextFile(new URL("./catalog-list.ts", import.meta.url));
  assert(src.includes('code: "catalog_read_failed"'));
  assert(src.includes('error: "Catalog read failed"'));
  assert(src.includes("}, 502);"));
  // The PostgREST message goes to the log line only.
  assertEquals(/json\(\{[^}]*err\.message/s.test(src), false);
  assertEquals(src.includes("error: error.message"), false);
});

Deno.test("the Map ranks in SQL and reads only the kept cards; the next ranks are dots (MESITA-6206)", async () => {
  // 1,500 places in the ring, ranked by the SQL answer (best first).
  const rows = Array.from({ length: 1500 }, (_, i) => row(i, { boost_tier: i === 1499 ? 2 : 0 }));
  const order = rows.map((r) => r.id).reverse();
  const fake = fakeRead(rows);
  // Cadence 0: the Organic lane alone (the weave's ad slots are pinned in
  // area-pipeline.test.ts, MESITA-5151).
  const cfg = {
    ...DISCOVERY_DEFAULTS,
    map: { ...DISCOVERY_DEFAULTS.map, placesShown: 50, dotsShown: 80 },
    params: { ...DISCOVERY_DEFAULTS.params, mix: { ...DISCOVERY_DEFAULTS.params.mix, adEvery: 0 } },
  };
  const calls: Record<string, unknown>[] = [];
  const limit = mapRankLimit(cfg.map);
  const kept = order.slice(0, limit);
  const { places, summary, dots } = await selectMapPool({
    rankMap: (args) => {
      calls.push(args);
      return Promise.resolve({
        data: {
          read: 1500,
          ranked: 1500,
          ids: kept,
          inorganic: kept,
          premier: [pid(1499)],
          points: Object.fromEntries(kept.map((id) => [id, [CENTER.lat, CENTER.lng]])),
        },
        error: null,
      });
    },
    read: fake.read,
    cfg,
    center: CENTER,
    radiusKm: 3,
    families: [],
    cardColumns: CARDS,
    wire,
  });
  // One rank: the box, the radius, no Proximity, each lane as deep as the dots need.
  assertEquals(calls.length, 1);
  assertEquals([calls[0].p_radius_km, calls[0].p_limit], [3, limit]);
  assert(limit >= 2 * 80);
  const config = calls[0].p_config as { organic: { halfKm: unknown }; ad: { halfKm: unknown } };
  assertEquals([config.organic.halfKm, config.ad.halfKm], [null, null]);
  assert((calls[0].p_south as number) < CENTER.lat && (calls[0].p_north as number) > CENTER.lat);
  // The kept 50 in the SQL order, scored here; one card read, boxed.
  assertEquals(places.map((p) => p.id), order.slice(0, 50));
  assertEquals(places[0].area.halfKm, null);
  assertEquals(summary.surface, "map");
  assertEquals([summary.read, summary.total, summary.returned, summary.chunks, summary.missing], [1500, 1500, 50, 1, 0]);
  assertEquals(fake.seen.length, 1);
  assertEquals(fake.seen[0].in!.length, 50);
  assertEquals(fake.seen[0].bbox, true);
  // Ranks 51..80 are dots; the Max place (rank 1) is a pin, not a dot.
  assertEquals(dots.map((d) => d.id), order.slice(50, 80));
  assertEquals(dots.some((d) => d.premier), false);
});

Deno.test("the Map: a failed rank is pass 1 and reads no card", async () => {
  const fake = fakeRead([row(0)]);
  const err = await assertRejects(
    () =>
      selectMapPool({
        rankMap: () => Promise.resolve({ data: null, error: { message: "boom", code: "57014" } }),
        read: fake.read,
        cfg: DISCOVERY_DEFAULTS,
        center: CENTER,
        radiusKm: 3,
        families: [],
        cardColumns: CARDS,
        wire,
      }),
    CatalogReadError,
  );
  assertEquals([err.pass, err.at, err.pgCode], [1, 0, "57014"]);
  assertEquals(fake.seen.length, 0);
});

Deno.test("list-places: a failed read is a 502 with the code and no PostgREST text", async () => {
  const src = await Deno.readTextFile(new URL("../../consumer-places-list/index.ts", import.meta.url)) +
    await Deno.readTextFile(new URL("./map-list.ts", import.meta.url));
  assert(src.includes("selectMapPool"));
  assert(src.includes('code: "places_read_failed"'));
  assertEquals(/json\(\{[^}]*err\.message/s.test(src), false);
  // No capped single read is left to rank a slice.
  assertEquals(src.includes(".limit("), false);
});

// Ad slots are money (Premier is the revenue stream, MESITA-5170): a reload
// reshuffles the organic places and rotates the Premier places among the
// slots, but no slot moves and no ad is lost or doubled.
Deno.test("a reload: ad slots never move, unseen places lead the pool, the same seed repeats (MESITA-5170)", () => {
  // One weave, adEvery 1: organic A..E ranked, Premier P..T in the slots.
  const order = ["A", "P", "B", "Q", "C", "R", "D", "S", "E", "T"];
  const adSlot = new Set(["P", "Q", "R", "S", "T"]);
  const run = (seed: number, temperature = 1) =>
    shuffleWeaves({ order, weaves: [10], adSlot, seen: new Set(["A", "B"]), poolWeaves: 1, temperature, seed });
  const out = run(42);
  const odd = out.filter((_, i) => i % 2 === 1);
  const even = out.filter((_, i) => i % 2 === 0);
  // Every slot still holds a Premier place, each exactly once.
  assertEquals([...odd].sort(), ["P", "Q", "R", "S", "T"]);
  // Places this guest has not been shown come first; seen ones last.
  assertEquals([...even.slice(0, 3)].sort(), ["C", "D", "E"]);
  assertEquals([...even.slice(3)].sort(), ["A", "B"]);
  // Deterministic per seed; Temperature 0 keeps ranked order and the ads.
  assertEquals(run(42), out);
  assertEquals(run(42, 0), ["C", "P", "D", "Q", "E", "R", "A", "S", "B", "T"]);
  // Across seeds the ads rotate.
  const slots = new Set(Array.from({ length: 20 }, (_, s) => run(s).filter((_, i) => i % 2 === 1).join("")));
  assert(slots.size > 1, "the Premier places never rotated");
});
