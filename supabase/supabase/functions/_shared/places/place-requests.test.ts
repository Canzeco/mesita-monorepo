import { assertEquals } from "jsr:@std/assert@1";
import type { SupabaseClient } from "jsr:@supabase/supabase-js@2";
import {
  type EnrichRunRow,
  firstEnrichViewRetryRefusal,
  loadFirstEnrichViewRetryRefusal,
  placeRequestLifecycle,
  placeRequestState,
  shouldTriggerRequestEnrichment,
  shouldTriggerRepeatEnrichment,
  shouldTriggerViewUpdate,
  viewCycleDue,
} from "./place-requests.ts";

const STAMP = "2026-08-28T00:00:00Z";

Deno.test("zero requests: listed, no auto-enrich", () => {
  assertEquals(
    placeRequestLifecycle({ requestCount: 0, enrichedAt: null }),
    "listed",
  );
  assertEquals(
    shouldTriggerRequestEnrichment({
      requestCount: 0,
      threshold: 3,
      contentState: "generating",
      enrichedAt: null,
    }),
    false,
  );
});

Deno.test("below-threshold requests: Requested, no auto-enrich", () => {
  assertEquals(
    placeRequestLifecycle({ requestCount: 2, enrichedAt: null }),
    "requested",
  );
  assertEquals(
    shouldTriggerRequestEnrichment({
      requestCount: 2,
      threshold: 3,
      contentState: "failed",
      enrichedAt: null,
    }),
    false,
  );
});

Deno.test("threshold crossing: trigger when not enriched and not already enriching", () => {
  assertEquals(
    shouldTriggerRequestEnrichment({
      requestCount: 3,
      threshold: 3,
      contentState: "failed",
      enrichedAt: null,
    }),
    true,
  );
  assertEquals(
    shouldTriggerRequestEnrichment({
      requestCount: 4,
      threshold: 3,
      contentState: "generating",
      enrichedAt: null,
    }),
    false,
  );
});

Deno.test("duplicate requests: count is the stored number, not a second increment", () => {
  const first = placeRequestState({
    requestCount: 1,
    threshold: 3,
    requested: true,
    contentState: "failed",
    enrichedAt: null,
  });
  const duplicate = placeRequestState({
    requestCount: 1,
    threshold: 3,
    requested: true,
    contentState: "failed",
    enrichedAt: null,
  });
  assertEquals(first.request_count, duplicate.request_count);
  assertEquals(first.request_lifecycle, "requested");
  assertEquals(
    shouldTriggerRequestEnrichment({
      requestCount: duplicate.request_count,
      threshold: 3,
      contentState: "failed",
      enrichedAt: null,
    }),
    false,
  );
});

Deno.test("enriched_at set: Enriched wins over a leftover request count", () => {
  assertEquals(
    placeRequestLifecycle({ requestCount: 7, enrichedAt: STAMP }),
    "enriched",
  );
  assertEquals(
    shouldTriggerRequestEnrichment({
      requestCount: 7,
      threshold: 3,
      contentState: "ready",
      enrichedAt: STAMP,
    }),
    false,
  );
  const state = placeRequestState({
    requestCount: 7,
    threshold: 3,
    requested: true,
    contentState: "ready",
    enrichedAt: STAMP,
  });
  assertEquals(state.is_profile_ready, true);
  assertEquals(state.is_enriched, true);
  assertEquals(state.request_lifecycle, "enriched");
});

Deno.test("Created place: ready + no enriched_at is NOT enriched and still accepts votes", () => {
  assertEquals(
    placeRequestLifecycle({ requestCount: 0, enrichedAt: null }),
    "listed",
  );
  assertEquals(
    placeRequestLifecycle({ requestCount: 2, enrichedAt: null }),
    "requested",
  );
  assertEquals(
    shouldTriggerRequestEnrichment({
      requestCount: 3,
      threshold: 3,
      contentState: "ready",
      enrichedAt: null,
    }),
    true,
  );
  const created = placeRequestState({
    requestCount: 2,
    threshold: 3,
    requested: true,
    contentState: "ready",
    enrichedAt: null,
  });
  assertEquals(created.is_profile_ready, true);
  assertEquals(created.is_enriched, false);
  assertEquals(created.request_lifecycle, "requested");
});

Deno.test("a missing enrichedAt never lets ready read as Enriched (MESITA-2154)", () => {
  // The deleted fallback treated `enrichedAt === undefined && ready` as
  // enriched; two admin EFs that forgot the column shipped requested=false.
  const state = placeRequestState({
    requestCount: 2,
    threshold: 3,
    requested: true,
    contentState: "ready",
    enrichedAt: undefined,
  });
  assertEquals(state.is_enriched, false);
  assertEquals(state.request_lifecycle, "requested");
});

Deno.test("Update every N views: each new view on a multiple of N, never a repeat view or mid-run (MESITA-2997)", () => {
  const base = { inserted: true, firstAfter: 10, everyViews: 10, contentState: "ready", enrichmentTriggered: false };
  assertEquals([9, 10, 11, 20, 30].map((n) => shouldTriggerViewUpdate({ ...base, requestCount: n })), [
    false,
    true,
    false,
    true,
    true,
  ]);
  assertEquals(shouldTriggerViewUpdate({ ...base, requestCount: 10, inserted: false }), false);
  assertEquals(shouldTriggerViewUpdate({ ...base, requestCount: 10, enrichmentTriggered: true }), false);
  assertEquals(shouldTriggerViewUpdate({ ...base, requestCount: 10, contentState: "generating" }), false);
  // First after 0 ran at create (MESITA-5285): views land on M, 2M…
  assertEquals([1, 10, 11].map((n) => shouldTriggerViewUpdate({ ...base, requestCount: n, firstAfter: 0 })), [
    false,
    true,
    false,
  ]);
});

Deno.test("first after N, then every M (MESITA-3934)", () => {
  const due = (count: number, firstAfter: number, every: number) => viewCycleDue({ count, firstAfter, every });
  // Pato's example: first at 5, then every 50.
  assertEquals([4, 5, 6, 54, 55, 105].map((n) => due(n, 5, 50)), [false, true, false, false, true, true]);
  // Every 0 runs once; first 0 is the create (count 0), then every M views.
  assertEquals([5, 55].map((n) => due(n, 5, 0)), [true, false]);
  assertEquals([0, 5, 10, 20].map((n) => due(n, 0, 10)), [true, false, true, true]);
  assertEquals([0, 1, 10].map((n) => due(n, 0, 0)), [true, false, false]);
});

Deno.test("Deep Enrich repeats only on an enriched place, on a new view at N + kM (MESITA-3934)", () => {
  const base = {
    inserted: true,
    threshold: 5,
    everyViews: 50,
    contentState: "ready",
    enrichedAt: "2026-11-01T00:00:00Z",
  };
  assertEquals([5, 54, 55, 105].map((n) => shouldTriggerRepeatEnrichment({ ...base, requestCount: n })), [
    false,
    false,
    true,
    true,
  ]);
  assertEquals(shouldTriggerRepeatEnrichment({ ...base, requestCount: 55, enrichedAt: null }), false);
  assertEquals(shouldTriggerRepeatEnrichment({ ...base, requestCount: 55, inserted: false }), false);
  assertEquals(shouldTriggerRepeatEnrichment({ ...base, requestCount: 55, everyViews: 0 }), false);
  assertEquals(shouldTriggerRepeatEnrichment({ ...base, requestCount: 55, contentState: "generating" }), false);
});

// Money (MESITA-6598): a failed first Enrich is retried by views at most once
// per 6 hours and three times in all, never on every view.
const NOW = Date.parse("2026-12-10T12:00:00Z");
const hoursAgo = (h: number) => new Date(NOW - h * 3_600_000).toISOString();
const run = (outcome: string, h: number): EnrichRunRow => ({ outcome, started_at: hoursAgo(h) });

Deno.test("a place with no failed run is retried by a view", () => {
  assertEquals(firstEnrichViewRetryRefusal([], NOW), null);
  assertEquals(firstEnrichViewRetryRefusal([run("succeeded", 1)], NOW), null);
});

Deno.test("cooldown: a failure under 6 hours ago refuses; at 6 hours a view retries", () => {
  assertEquals(typeof firstEnrichViewRetryRefusal([run("failed", 0)], NOW), "string");
  assertEquals(typeof firstEnrichViewRetryRefusal([run("failed", 5.99)], NOW), "string");
  assertEquals(typeof firstEnrichViewRetryRefusal([run("abandoned", 1)], NOW), "string");
  assertEquals(firstEnrichViewRetryRefusal([run("failed", 6)], NOW), null);
  assertEquals(firstEnrichViewRetryRefusal([run("failed", 30), run("failed", 7)], NOW), null);
});

Deno.test("cap: three failures refuse for good, however old", () => {
  const three = [run("failed", 100), run("failed", 200), run("abandoned", 300)];
  const why = firstEnrichViewRetryRefusal(three, NOW);
  assertEquals(typeof why, "string");
  assertEquals(why?.startsWith("3 Enrich runs failed"), true);
  assertEquals(typeof firstEnrichViewRetryRefusal([...three, run("failed", 400)], NOW), "string");
});

Deno.test("a succeeded run resets the count: only failures after it count", () => {
  const rows = [run("failed", 10), run("succeeded", 20), run("failed", 30), run("failed", 40), run("failed", 50)];
  assertEquals(firstEnrichViewRetryRefusal(rows, NOW), null);
  // Order of the rows read does not matter.
  assertEquals(firstEnrichViewRetryRefusal([...rows].reverse(), NOW), null);
  // Superseded runs are neither a failure nor a reset.
  assertEquals(firstEnrichViewRetryRefusal([run("superseded", 1)], NOW), null);
});

Deno.test("a run with an unreadable start counts as just now: the guard fails closed", () => {
  assertEquals(typeof firstEnrichViewRetryRefusal([{ outcome: "failed", started_at: "garbage" }], NOW), "string");
});

function runsAdmin(result: { data: unknown; error: { message: string } | null }) {
  const seen: { table: string; place?: string } = { table: "" };
  const builder: Record<string, unknown> = {
    select: () => builder,
    eq: (_col: string, value: string) => {
      seen.place = value;
      return builder;
    },
    not: () => builder,
    order: () => builder,
    limit: () => Promise.resolve(result),
  };
  const admin = {
    from(table: string) {
      seen.table = table;
      return builder;
    },
  } as unknown as SupabaseClient;
  return { admin, seen };
}

Deno.test("the guard reads the place's runs, and a failed read refuses the paid run", async () => {
  const ok = runsAdmin({ data: [run("failed", 1)], error: null });
  assertEquals(typeof await loadFirstEnrichViewRetryRefusal(ok.admin, "place-1", NOW), "string");
  assertEquals(ok.seen, { table: "place_enrichment_runs", place: "place-1" });
  const empty = runsAdmin({ data: [], error: null });
  assertEquals(await loadFirstEnrichViewRetryRefusal(empty.admin, "place-1", NOW), null);
  const broken = runsAdmin({ data: null, error: { message: "boom" } });
  assertEquals(typeof await loadFirstEnrichViewRetryRefusal(broken.admin, "place-1", NOW), "string");
});
