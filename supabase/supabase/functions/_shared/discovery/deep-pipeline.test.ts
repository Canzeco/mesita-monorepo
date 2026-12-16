// The Deep pipeline (MESITA-2327): lazy, Description-ranked, Chat-facing.
import { assert, assertEquals } from "jsr:@std/assert@1";
import { type DeepRow, runDeepPipeline } from "./deep-pipeline.ts";
import { CHAT_RULES, resolveMemoSystemPrompt } from "./memo-prompt.ts";

const row = (id: string, embedding: unknown, over: Partial<DeepRow> = {}): DeepRow => ({
  id,
  slug: id,
  name: id.toUpperCase(),
  address: "Roma Nte.",
  family_keys: ["drinks"],
  google_stars_overall: 4.6,
  google_review_count: 300,
  description: "A dim jazz bar with a short cocktail list.",
  embedding,
  ...over,
});

function deps(rows: DeepRow[] | null, vector: number[] | null = [1, 0]) {
  let embeds = 0;
  let pools = 0;
  return {
    counts: () => ({ embeds, pools }),
    d: {
      query: "an intimate jazz bar",
      config: { limit: 5, minSimilarity: 0 },
      embed: (_: string) => {
        embeds++;
        return Promise.resolve(vector);
      },
      pool: () => {
        pools++;
        return Promise.resolve(rows);
      },
    },
  };
}

Deno.test("deep: the query is embedded once and places rank by Description", async () => {
  const { d, counts } = deps([
    row("loose", [0.6, 0.8]),
    row("close", [0.95, 0.31]),
    row("exact", [1, 0]),
  ]);
  const out = await runDeepPipeline(d);
  assertEquals(out.places.map((p) => p.id), ["exact", "close", "loose"]);
  assertEquals(counts().embeds, 1);
  assert(out.places[0].similarity > out.places[1].similarity);
});

Deno.test("deep is lazy: a query too short to describe anything embeds nothing", async () => {
  const { d, counts } = deps([row("a", [1, 0])]);
  const out = await runDeepPipeline({ ...d, query: " a " });
  assertEquals(out, { places: [], embedded: false });
  assertEquals(counts(), { embeds: 0, pools: 0 });
});

Deno.test("deep missing data: a place without a summary vector is left out, not ranked last", async () => {
  const { d } = deps([row("no-vector", null), row("ok", [1, 0])]);
  const out = await runDeepPipeline(d);
  assertEquals(out.places.map((p) => p.id), ["ok"]);
});

Deno.test("deep: the floor and the limit come from the Deep box", async () => {
  const { d } = deps([row("hi", [1, 0]), row("lo", [0.2, 0.98]), row("mid", [0.8, 0.6])]);
  const floored = await runDeepPipeline({ ...d, config: { limit: 5, minSimilarity: 0.5 } });
  assertEquals(floored.places.map((p) => p.id), ["hi", "mid"]);
  const limited = await runDeepPipeline({ ...d, config: { limit: 1, minSimilarity: 0 } });
  assertEquals(limited.places.map((p) => p.id), ["hi"]);
});

Deno.test("deep fails soft: no vector or no pool is an empty answer", async () => {
  assertEquals((await runDeepPipeline(deps([row("a", [1, 0])], null).d)).places, []);
  assertEquals((await runDeepPipeline(deps(null).d)).places, []);
});

Deno.test("the Chat Agent calls the Deep pipeline, never a source", async () => {
  const chat = await Deno.readTextFile(new URL("../../consumer-memo-ask/index.ts", import.meta.url)) +
    await Deno.readTextFile(new URL("./memo-ask.ts", import.meta.url)) +
    await Deno.readTextFile(new URL("./chat-wiring.ts", import.meta.url)) +
    await Deno.readTextFile(new URL("./chat-tools.ts", import.meta.url));
  assert(chat.includes("runDeepPipeline("));
  for (const source of [
    'from("profiles")',
    "searchNearbyPlaces",
    "fetchTextSearch",
    "fetchAutocomplete",
    "embedSingle",
    // The Google-backed wrappers too: Chat names only Mesita places.
    "selectAreaPool",
    "runConsumerNamePipeline",
    "runAdminNamePipeline",
    "searchNearby",
  ]) {
    assertEquals(chat.includes(source), false, source);
  }
});

// ── MESITA-2338: the Chat wire, the persona and Memo's data paths ──────────

Deno.test("a saved persona never drops the chat's rules", () => {
  assert(resolveMemoSystemPrompt("Speak like a pirate.").endsWith(CHAT_RULES));
  assert(resolveMemoSystemPrompt(null).endsWith(CHAT_RULES));
});

Deno.test("Chat makes no database client of its own", async () => {
  const chat = await Deno.readTextFile(new URL("../../consumer-memo-ask/index.ts", import.meta.url)) +
    await Deno.readTextFile(new URL("./memo-ask.ts", import.meta.url)) +
    await Deno.readTextFile(new URL("./chat-wiring.ts", import.meta.url)) +
    await Deno.readTextFile(new URL("./chat-tools.ts", import.meta.url));
  // The one client is the door's (MESITA-3612).
  assertEquals(chat.includes("adminClient("), false);
  assertEquals(chat.includes("createClient("), false);
});

// ── MESITA-2330: the pool cap is never why a matching place is missing ────

Deno.test("Deep's pool is the kNN in Postgres, with no row cap of its own", async () => {
  const src = await Deno.readTextFile(new URL("./deep-pipeline.ts", import.meta.url));
  const pool = src.slice(src.indexOf("pool: async (vector, config)"));
  assert(pool.includes('.rpc("deep_knn",'));
  // The only k is Deep's own result limit; no fetch cap, no id-ordered slice.
  assert(pool.includes("p_limit: config.limit"));
  assertEquals(/\.limit\(|\.range\(|DEEP_POOL/.test(src), false);
});

Deno.test("deep: the pool receives the query vector and Deep's config", async () => {
  let seen: { vector: number[]; limit: number } | null = null;
  const out = await runDeepPipeline({
    query: "an intimate jazz bar",
    config: { limit: 3, minSimilarity: 0 },
    embed: () => Promise.resolve([1, 0]),
    pool: (vector, config) => {
      seen = { vector, limit: config.limit };
      return Promise.resolve([row("a", [1, 0])]);
    },
  });
  assertEquals(seen, { vector: [1, 0], limit: 3 });
  assertEquals(out.places.map((p) => p.id), ["a"]);
});
