import { assertEquals } from "jsr:@std/assert@1";
import * as server from "./discovery-surface.ts";
import * as admin from "../../../../../apps/web-admin/src/app/(app)/filters-config/discovery-surface.ts";

Deno.test("admin Discovery renders the runtime model, not a second one", () => {
  assertEquals(admin.DISCOVERY_FIELDS, server.DISCOVERY_FIELDS);
  assertEquals(admin.DISCOVERY_FIELD_LABELS, server.DISCOVERY_FIELD_LABELS);
  assertEquals(admin.DISCOVERY_SOURCE_KEYS, server.DISCOVERY_SOURCE_KEYS);
  assertEquals(admin.DISCOVERY_SOURCES, server.DISCOVERY_SOURCES);
  assertEquals(admin.DISCOVERY_SIGNAL_KEYS, server.DISCOVERY_SIGNAL_KEYS);
  assertEquals(admin.DISCOVERY_SIGNALS, server.DISCOVERY_SIGNALS);
  assertEquals(admin.DISCOVERY_GATE_KEYS, server.DISCOVERY_GATE_KEYS);
  assertEquals(admin.DISCOVERY_GATES, server.DISCOVERY_GATES);
  assertEquals(admin.DISCOVERY_PIPELINE_KEYS, server.DISCOVERY_PIPELINE_KEYS);
  assertEquals(admin.DISCOVERY_PIPELINES, server.DISCOVERY_PIPELINES);
  assertEquals(admin.CATALOG_FAMILY_FACTS, server.CATALOG_FAMILY_FACTS);
  for (const p of server.DISCOVERY_PIPELINE_KEYS) {
    for (const sig of server.DISCOVERY_SIGNAL_KEYS) {
      assertEquals(admin.sourcesFeedingSignal(p, sig), server.sourcesFeedingSignal(p, sig));
    }
  }
});

// MESITA-5151: the admin's Feeds box lists the feeds the Edge Functions weave.
import * as serverFeeds from "./discovery-feeds.ts";
import * as adminFeeds from "../../../../../apps/web-admin/src/app/(app)/filters-config/discovery-feeds.ts";
import { weaveLanes } from "./pipeline-signals-weave.ts";
import { RECIPE_ROWS } from "./discovery-recipes.ts";

Deno.test("admin Feeds rows are the feeds the Edge Functions weave (MESITA-5151)", () => {
  assertEquals(adminFeeds.FEED_KEYS, serverFeeds.FEED_KEYS);
  assertEquals(adminFeeds.FEEDS, serverFeeds.FEEDS);
  assertEquals(adminFeeds.splitBatch(10, 2), serverFeeds.splitBatch(10, 2));
  for (const f of Object.values(serverFeeds.FEEDS)) {
    for (const o of f.organic) assertEquals((RECIPE_ROWS as readonly string[]).includes(o), true, o);
    assertEquals((RECIPE_ROWS as readonly string[]).includes(f.inorganic), true, f.inorganic);
  }
});

Deno.test("Per weave is weaveLanes' first weave, in both twins (MESITA-5151)", () => {
  // Lanes longer than any batch, overlapping like the live ones (every place
  // in both), so the first weave is a full one.
  const ids = Array.from({ length: 80 }, (_, i) => `p${i}`);
  for (const [o, i, cadence] of [[10, 10, 1], [10, 10, 0], [10, 3, 3], [5, 10, 2], [4, 10, 5], [25, 25, 10], [1, 1, 1]]) {
    const woven = weaveLanes([{ key: "o", ids, batch: o }], { key: "i", ids: [...ids].reverse(), batch: i }, cadence);
    const want = woven.weaves[0];
    const s = serverFeeds.perWeave(o, i, cadence);
    const a = adminFeeds.perWeave(o, i, cadence);
    assertEquals(s?.total, want, `${o}/${i}/${cadence}`);
    assertEquals(a, s);
    assertEquals(s!.inorganic, woven.adIds.filter((id) => woven.order.indexOf(id) < want).length);
  }
  assertEquals(serverFeeds.perWeave(Number.NaN, 10, 1), null);
});
