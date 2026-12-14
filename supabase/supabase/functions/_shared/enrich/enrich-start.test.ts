import { assert, assertEquals } from "jsr:@std/assert@1";
import type { SupabaseClient } from "jsr:@supabase/supabase-js@2";
import { RESOLVER_INSTRUCTIONS } from "./enrich-channel-discovery.ts";
import { buildScoutInput, SCOUT_INSTRUCTIONS } from "./enrich-serp.ts";
import {
  contentStateAfterRefusal,
  ENRICHING_PATCH,
  enrichmentKnobs,
  enrichmentRun,
  ownedPlaceIds,
  renderApiKey,
  scoutInputFor,
  FIRECRAWL_FLOOR,
  heldToFirecrawlFloor,
  splitClaims,
  startEnrichment,
} from "./enrich-start.ts";

const ONE = { placeId: "place-1", googlePlaceId: "ChIJ-1" };
const TWO = { placeId: "place-2", googlePlaceId: "ChIJ-2" };

Deno.test("one place starts enrich single place with its Google id", () => {
  assertEquals(enrichmentRun([ONE]), {
    task: "mesita-monorepo/enrich-single-place",
    input: [ONE],
  });
});

Deno.test("enriching is the state alone, not a profile field", () => {
  assertEquals(ENRICHING_PATCH, { content_state: "generating" });
  assertEquals(Object.keys(ENRICHING_PATCH), ["content_state"]);
});

Deno.test("the Render key is the secret that exists", () => {
  const env = {
    get(name: string) {
      if (name === "RENDER_KEY") return " live-key ";
      if (name === "RENDER_API_KEY") return "old-key";
      return undefined;
    },
  };
  assertEquals(renderApiKey(env), "live-key");
  assertEquals(renderApiKey({ get: (name) => name === "RENDER_API_KEY" ? "old-key" : undefined }), "old-key");
  assertEquals(renderApiKey({ get: () => undefined }), "");
});

Deno.test("the Enrichment page rides on the job, with the Scout and Resolver texts the console shows", () => {
  const knobs = enrichmentKnobs({
    discoverCandidates: {
      website_url: 5,
      instagram_url: 7,
      facebook_url: 3,
      opentable_url: 3,
      uber_eats_url: 3,
    },
    perplexityPreset: "pro-search",
    enricherModel: "gpt-6-luna",
    gatherGoogleImages: 10,
    gatherInstagramDepth: 10,
    analyzeGoogleImages: 10,
    analyzeInstagramImages: 10,
    saveTotalImages: 10,
    visionEnabled: true,
    saveImagesToStorage: true,
    imageAnalysisPrompt: "describe the room",
    imageSortingPrompt: "best room first",
  });
  assertEquals(knobs.discoverInstagramN, 7);
  assertEquals(knobs.visionModel, "gpt-6-luna");
  assertEquals(knobs.sortModel, "gpt-6-luna");
  assertEquals(knobs.resolverInstructions, RESOLVER_INSTRUCTIONS);
  assertEquals(knobs.scoutInstructions, SCOUT_INSTRUCTIONS);
  assertEquals(knobs.imageAnalysisPrompt, "describe the room");
});

Deno.test("the Scout's message is the console's builder over the saved place", () => {
  const saved = {
    name: "Contramar",
    google_name: "Contramar Roma",
    address: "Durango 200, Roma Nte., CDMX",
    category: "seafood_restaurant",
    category_label: "Seafood Restaurant",
    website_url: "https://contramar.com.mx",
  };
  assertEquals(
    scoutInputFor(saved),
    buildScoutInput({
      name: "Contramar",
      locationLine: "Durango 200, Roma Nte., CDMX",
      category: "Seafood Restaurant",
      website: "https://contramar.com.mx",
    }),
  );
  assert(scoutInputFor(saved)!.includes("Website on file: https://contramar.com.mx"));
});

Deno.test("the Scout's message falls back to the Google name and drops an undefined category", () => {
  assertEquals(
    scoutInputFor({ name: null, google_name: "Bar X", address: "", category: "undefined" }),
    buildScoutInput({ name: "Bar X", locationLine: "", category: null }),
  );
  assertEquals(scoutInputFor({ name: "", google_name: "" }), null);
});

Deno.test("a list starts enrich multiple places", () => {
  assertEquals(enrichmentRun([ONE, TWO]), {
    task: "mesita-monorepo/enrich-multiple-places",
    input: [[ONE, TWO]],
  });
});

Deno.test("a refused start turns enriching off: ready, enriched or not (MESITA-6926)", () => {
  assertEquals(contentStateAfterRefusal({ content_state: "generating", enriched_at: "2026-10-01T00:00:00Z" }), "ready");
  assertEquals(contentStateAfterRefusal({ content_state: "generating", enriched_at: null }), "ready");
  assertEquals(contentStateAfterRefusal({ content_state: "ready", enriched_at: null }), null);
});

// A database of places where `enriching` names the ones a run already holds.
// The claim is `update places ... where content_state <> 'generating'`.
function fakeAdmin(enriching: Set<string>, rowsOf: { missing?: Set<string>; archived?: Set<string> } = {}) {
  const writes: string[] = [];
  const released: Record<string, unknown>[] = [];
  const client = {
    from(table: string) {
      const q = { table, op: "select", id: "", neq: "", ids: [] as string[], patch: {} as Record<string, unknown> };
      const builder: Record<string, unknown> = {
        select: () => builder,
        update: (patch?: Record<string, unknown>) => {
          q.op = "update";
          q.patch = patch ?? {};
          return builder;
        },
        in: (_col: string, ids: string[]) => {
          q.ids = ids;
          return builder;
        },
        eq: (col: string, value: string) => {
          if (col === "id") q.id = value;
          return builder;
        },
        is: () => builder,
        neq: (_col: string, value: string) => {
          q.neq = value;
          return builder;
        },
        maybeSingle: () => {
          const r = resolve();
          return Promise.resolve(q.op === "select" && q.id && Array.isArray(r.data) ? { ...r, data: r.data[0] ?? null } : r);
        },
        single: () => Promise.resolve(resolve()),
        then: (ok: (v: unknown) => unknown) => Promise.resolve(resolve()).then(ok),
      };
      const resolve = () => {
        if (table === "places" && q.op === "update") {
          if (q.neq === "generating" && enriching.has(q.id)) return { data: null, error: null };
          const next = q.patch.content_state ?? q.patch.content_status;
          if (next && next !== "generating") {
            released.push({ id: q.id, content_state: next });
            enriching.delete(q.id);
            return { data: { id: q.id }, error: null };
          }
          writes.push(q.id);
          enriching.add(q.id);
          return { data: { id: q.id }, error: null };
        }
        if (table === "places" && q.op === "select") {
          return {
            data: (q.ids.length ? q.ids : [q.id]).filter((id) => !rowsOf.missing?.has(id)).map((id) => ({
              id,
              state: rowsOf.archived?.has(id) ? "archived" : "active",
              content_state: enriching.has(id) ? "generating" : "ready",
              enriched_at: null,
              google_place_id: `ChIJ-${id}`,
              name: id,
              instagram_url: " https://www.instagram.com/saved ",
              facebook_url: "  ",
              updated_at: null,
            })),
            error: null,
          };
        }
        return { data: null, error: null };
      };
      return builder;
    },
  };
  return { admin: client as unknown as SupabaseClient, writes, released };
}

const ENV = { get: (name: string) => (name === "RENDER_KEY" ? "key" : undefined) };

Deno.test("a second press on a place already enriching is refused before Render is paid", async () => {
  const { admin } = fakeAdmin(new Set(["place-1"]));
  let renderCalls = 0;
  const started = await startEnrichment(admin, {
    placeIds: ["place-1"],
    env: ENV,
    fetchImpl: () => {
      renderCalls++;
      return Promise.resolve(new Response("{}"));
    },
  });
  assertEquals(started, { ok: false, status: 409, error: "Already enriching.", blocked: "enriching" });
  assertEquals(renderCalls, 0);
});

Deno.test("a double press starts one run: the first claims, the second is refused", async () => {
  const { admin } = fakeAdmin(new Set());
  const bodies: unknown[] = [];
  const fetchImpl = (_url: string | URL | Request, init?: RequestInit) => {
    bodies.push(JSON.parse(String(init?.body)));
    return Promise.resolve(new Response("{}"));
  };
  const first = await startEnrichment(admin, { placeIds: ["place-1"], env: ENV, fetchImpl: fetchImpl as typeof fetch });
  const second = await startEnrichment(admin, { placeIds: ["place-1"], env: ENV, fetchImpl: fetchImpl as typeof fetch });
  assertEquals(first.ok, true);
  assertEquals(second.ok ? null : second.status, 409);
  assertEquals(bodies.length, 1);
});

const BATCH_ENV = { get: (name: string) => (name === "RENDER_KEY" || name === "FIRECRAWL_KEY" ? "key" : undefined) };

/** Firecrawl answers `remaining`; every other call is Render's. */
function vendors(remaining: number | null) {
  const render: { input: unknown[] }[] = [];
  const fetchImpl = ((url: string, init?: RequestInit) => {
    if (String(url).includes("firecrawl")) {
      return Promise.resolve(new Response(JSON.stringify({ data: remaining === null ? {} : { remainingCredits: remaining } })));
    }
    render.push(JSON.parse(String(init?.body)));
    return Promise.resolve(new Response("{}"));
  }) as unknown as typeof fetch;
  return { render, fetchImpl };
}

// Money (MESITA-5977): an admin batch never claims a place or pays Render
// when Firecrawl cannot pay for Links.
Deno.test("a batch under the Firecrawl floor, or with an unreadable balance, is refused before any claim", async () => {
  for (const remaining of [null, 0, FIRECRAWL_FLOOR - 1]) {
    const { admin, writes } = fakeAdmin(new Set());
    const { render, fetchImpl } = vendors(remaining);
    const started = await startEnrichment(admin, { placeIds: ["place-1", "place-3"], env: BATCH_ENV, fetchImpl });
    assertEquals(started.ok ? null : started.status, 402);
    assertEquals(writes, []);
    assertEquals(render.length, 0);
  }
});

Deno.test("a batch at the floor starts; one place is not held to it", async () => {
  const batch = vendors(FIRECRAWL_FLOOR);
  const many = await startEnrichment(fakeAdmin(new Set()).admin, {
    placeIds: ["place-1", "place-3"],
    env: BATCH_ENV,
    fetchImpl: batch.fetchImpl,
  });
  assertEquals(many.ok, true);
  assertEquals(batch.render.length, 1);
  const single = vendors(0);
  const one = await startEnrichment(fakeAdmin(new Set()).admin, { placeIds: ["place-1"], env: ENV, fetchImpl: single.fetchImpl });
  assertEquals(one.ok, true);
});

Deno.test("two batches pressed at once claim each place once, past the floor check", async () => {
  const { admin, writes } = fakeAdmin(new Set());
  const { render, fetchImpl } = vendors(500);
  const [a, b] = await Promise.all([
    startEnrichment(admin, { placeIds: ["place-1", "place-3"], env: BATCH_ENV, fetchImpl }),
    startEnrichment(admin, { placeIds: ["place-1", "place-3"], env: BATCH_ENV, fetchImpl }),
  ]);
  const started = [a, b].flatMap((res) => res.ok ? res.started : []);
  assertEquals(started.sort(), ["place-1", "place-3"]);
  assertEquals(writes.sort(), ["place-1", "place-3"]);
  assertEquals(render.length, [a, b].filter((res) => res.ok).length);
});

Deno.test("a list skips the places already enriching and starts the rest", async () => {
  const { admin, writes } = fakeAdmin(new Set(["place-2"]));
  const bodies: { input: unknown[] }[] = [];
  const started = await startEnrichment(admin, {
    placeIds: ["place-1", "place-2", "place-3"],
    env: BATCH_ENV,
    fetchImpl: ((url: string, init?: RequestInit) => {
      if (String(url).includes("firecrawl")) {
        return Promise.resolve(new Response(JSON.stringify({ data: { remainingCredits: 500 } })));
      }
      bodies.push(JSON.parse(String(init?.body)));
      return Promise.resolve(new Response("{}"));
    }) as unknown as typeof fetch,
  });
  assertEquals(started.ok && { started: started.started, skipped: started.skipped }, {
    started: ["place-1", "place-3"],
    skipped: ["place-2"],
  });
  assertEquals(writes, ["place-1", "place-3"]);
  const jobs = bodies[0].input[0] as { placeId: string }[];
  assertEquals(jobs.map((job) => job.placeId), ["place-1", "place-3"]);
});

// Without them Sync reads no link and turns a real account's Found off (MESITA-3251).
Deno.test("the job carries the saved links, so a run that finds none still checks them", async () => {
  const { admin } = fakeAdmin(new Set());
  const bodies: { input: unknown[] }[] = [];
  await startEnrichment(admin, {
    placeIds: ["place-1"],
    env: ENV,
    fetchImpl: ((_url: string, init?: RequestInit) => {
      bodies.push(JSON.parse(String(init?.body)));
      return Promise.resolve(new Response("{}"));
    }) as unknown as typeof fetch,
  });
  const job = bodies[0].input[0] as Record<string, unknown>;
  assertEquals(job.savedInstagramUrl, "https://www.instagram.com/saved");
  assertEquals(job.savedFacebookUrl, null);
});

Deno.test("splitClaims keeps the order the places were asked in", () => {
  assertEquals(splitClaims(["a", "b", "c"], [false, true, false]), { started: ["b"], skipped: ["a", "c"] });
});

Deno.test("a place with a live owner is never enriched (MESITA-3934)", () => {
  const owned = ownedPlaceIds([
    { place_id: "a", expires_at: "infinity", revoked_at: null },
    { place_id: "b", expires_at: "2000-01-01T00:00:00Z", revoked_at: null },
  ]);
  assertEquals([...owned], ["a"]);
});

// A start that fails after the claim gives every claimed place back, on a
// refusal and on a thrown fetch alike (never enriched: ready, MESITA-6926).
Deno.test("a Render refusal or a thrown fetch frees every claimed place", async () => {
  for (const fetchImpl of [
    () => Promise.resolve(new Response("nope", { status: 500 })),
    () => Promise.reject(new Error("socket closed")),
  ]) {
    const { admin, released } = fakeAdmin(new Set());
    const started = await startEnrichment(admin, {
      placeIds: ["place-1", "place-3"],
      env: BATCH_ENV,
      fetchImpl: ((url: string, init?: RequestInit) =>
        String(url).includes("firecrawl") ? vendors(500).fetchImpl(url, init) : fetchImpl()) as typeof fetch,
    });
    assertEquals(started.ok ? null : started.status, 502);
    assertEquals(released.map((r) => r.id).sort(), ["place-1", "place-3"]);
    assertEquals(released.every((r) => r.content_state === "ready"), true);
  }
});

Deno.test("one missing, deleted or Place-ID-less place skips alone; the rest start", async () => {
  const { admin } = fakeAdmin(new Set(), { missing: new Set(["place-2"]), archived: new Set(["place-3"]) });
  const { render, fetchImpl } = vendors(500);
  const started = await startEnrichment(admin, {
    placeIds: ["place-1", "place-2", "place-3"],
    env: BATCH_ENV,
    fetchImpl,
  });
  assertEquals(started.ok, true);
  if (!started.ok) return;
  assertEquals(started.started, ["place-1"]);
  assertEquals(started.skipped.sort(), ["place-2", "place-3"]);
  assertEquals(started.skippedWhy.map((row) => row.placeId).sort(), ["place-2", "place-3"]);
  assertEquals(render.length, 1);
  const none = await startEnrichment(fakeAdmin(new Set(), { archived: new Set(["place-1"]) }).admin, {
    placeIds: ["place-1"],
    env: ENV,
    fetchImpl: vendors(500).fetchImpl,
  });
  assertEquals(none.ok ? null : none.status, 409);
});

// Money (MESITA-6598): a view's start is held to the Firecrawl floor even for
// one place; an admin's single press is not.
Deno.test("a view's single-place start under the Firecrawl floor is refused before any claim", async () => {
  for (const remaining of [null, 0, FIRECRAWL_FLOOR - 1]) {
    const { admin, writes } = fakeAdmin(new Set());
    const { render, fetchImpl } = vendors(remaining);
    const started = await startEnrichment(admin, { placeIds: ["place-1"], env: BATCH_ENV, fetchImpl, trigger: "on_visit" });
    assertEquals(started.ok ? null : started.status, 402);
    assertEquals(writes, []);
    assertEquals(render.length, 0);
  }
  const at = vendors(FIRECRAWL_FLOOR);
  const one = await startEnrichment(fakeAdmin(new Set()).admin, { placeIds: ["place-1"], env: BATCH_ENV, fetchImpl: at.fetchImpl, trigger: "on_visit" });
  assertEquals(one.ok, true);
  assertEquals(at.render.length, 1);
});

Deno.test("heldToFirecrawlFloor: a batch or a view; never one admin press or a caller that checked", () => {
  assertEquals(heldToFirecrawlFloor({ places: 2 }), true);
  assertEquals(heldToFirecrawlFloor({ places: 1, trigger: "on_visit" }), true);
  assertEquals(heldToFirecrawlFloor({ places: 1 }), false);
  assertEquals(heldToFirecrawlFloor({ places: 1, trigger: "manual" }), false);
  assertEquals(heldToFirecrawlFloor({ places: 1, trigger: "on_create" }), false);
  assertEquals(heldToFirecrawlFloor({ places: 5, trigger: "on_visit", firecrawlChecked: true }), false);
});
