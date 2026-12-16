// No DB rows from load, render, scroll, prefetch or select (MESITA-2298 §4,
// MESITA-2302 §9). The two discovery EFs and the engine read; the only row
// a load may mint is the per-IP Nearby ledger, behind
// `consumeNearbyGoogleQuota`, which meters a billed Google call. The RPCs
// allowed are `catalog_rank_lanes`
// (MESITA-4454), `map_rank_lanes` (MESITA-6206), `discovery_growth_bases` (MESITA-4514) and `deep_knn`
// (MESITA-2330), STABLE functions: Postgres refuses a write inside them.
import { assertEquals } from "jsr:@std/assert@1";

const FILES = [
  "../../consumer-places-list/index.ts",
  "../../consumer-catalog-list/index.ts",
  "./map-list.ts",
  "./catalog-list.ts",
  "./area-pipeline.ts",
  "./area-pool-shape.ts",
  "./area-read.ts",
  "./rank-lanes-sql.ts",
  "./catalog-pool.ts",
  "./area-chat.ts",
  "./area-score.ts",
  "./pipeline-signals.ts",
  "./pipeline-signals-score.ts",
  "./pipeline-signals-weave.ts",
  "./deep-pipeline.ts",
  "../../consumer-memo-ask/index.ts",
  "./memo-ask.ts",
  "./chat-agent.ts",
  "./chat-tools.ts",
  "./chat-wiring.ts",
  "./memo-openai-turn.ts",
];

for (const file of FILES) {
  Deno.test(`read-only: ${file} writes no rows`, async () => {
    const src = (await Deno.readTextFile(new URL(file, import.meta.url)))
      .replaceAll('.rpc("catalog_rank_lanes",', "")
      .replaceAll('.rpc("map_rank_lanes",', "")
      .replaceAll('.rpc("discovery_growth_bases",', "")
      .replaceAll('.rpc("deep_knn",', "");
    for (const write of [".insert(", ".update(", ".upsert(", ".delete(", ".rpc("]) {
      assertEquals(src.includes(write), false, `${file} calls ${write}`);
    }
    // Chat proposes a table, never books, moves or cancels one (MESITA-7163).
    for (const create of ["createPlace", "getOrCreate", "consumer-place-create", "reservation-book.ts", "reservation-reschedule.ts", "reservation-guest-cancel.ts", "invokeInternalCaller"]) {
      assertEquals(src.includes(create), false, `${file} names ${create}`);
    }
  });
}
