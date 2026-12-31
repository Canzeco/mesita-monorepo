import { assertEquals } from "jsr:@std/assert@1";
import type { SupabaseClient } from "jsr:@supabase/supabase-js@2";
import { AGENT_COOLDOWN_MS, AGENT_ENRICH_MAX, agentEnrichIds, cooldownRefusal, startAgentEnrich } from "./agent-enrich.ts";
import { FIRECRAWL_FLOOR } from "./enrich-start.ts";

// Money: an agent start must never reach Render (or the catalog) when
// Firecrawl cannot pay for Links, nor carry more than AGENT_ENRICH_MAX places.

const ENV = { get: (n: string) => (n === "FIRECRAWL_KEY" || n === "RENDER_KEY" ? "key" : undefined) };

function vendors(remaining: number | null) {
  const render: unknown[] = [];
  const fetchImpl = ((url: string, init?: RequestInit) => {
    if (url.includes("firecrawl")) {
      return Promise.resolve(new Response(JSON.stringify({ data: remaining === null ? {} : { remainingCredits: remaining } })));
    }
    render.push(init?.body);
    return Promise.resolve(new Response("{}"));
  }) as unknown as typeof fetch;
  return { render, fetchImpl };
}

const untouchable = {
  from: () => {
    throw new Error("the catalog must not be read");
  },
} as unknown as SupabaseClient;

Deno.test("agent enrich refuses under the Firecrawl floor and calls nothing else", async () => {
  for (const remaining of [null, 0, FIRECRAWL_FLOOR - 1]) {
    const { render, fetchImpl } = vendors(remaining);
    const res = await startAgentEnrich(untouchable, ["ChIJa"], { env: ENV, fetchImpl });
    assertEquals(res.ok, false);
    assertEquals(res.ok ? 0 : res.status, 402);
    assertEquals(render.length, 0);
  }
});

// Money: a caller in a loop starts one place at most once an hour.
Deno.test("a place changed within the hour is not started again", () => {
  const now = Date.parse("2026-10-28T12:00:00Z");
  assertEquals(cooldownRefusal(new Date(now - 2 * AGENT_COOLDOWN_MS).toISOString(), now), null);
  assertEquals(cooldownRefusal(null, now), null);
  assertEquals(typeof cooldownRefusal(new Date(now - 60_000).toISOString(), now), "string");
});

Deno.test("agent enrich carries at most the cap, unique and trimmed", () => {
  assertEquals(agentEnrichIds([" a ", "a", "b"]), { ok: true, ids: ["a", "b"] });
  assertEquals(agentEnrichIds([]).ok, false);
  assertEquals(agentEnrichIds("a").ok, false);
  assertEquals(agentEnrichIds(Array.from({ length: AGENT_ENRICH_MAX + 1 }, (_, i) => `id${i}`)).ok, false);
});

// Money: Links spends about 15 credits a place, so a full 10-place call needs
// more than the flat floor.
Deno.test("agent enrich holds a call to 15 credits a place when that tops the floor", async () => {
  const ids = Array.from({ length: AGENT_ENRICH_MAX }, (_, i) => `id${i}`);
  const { render, fetchImpl } = vendors(AGENT_ENRICH_MAX * 15 - 1);
  const res = await startAgentEnrich(untouchable, ids, { env: ENV, fetchImpl });
  assertEquals(res.ok ? null : res.status, 402);
  assertEquals(render.length, 0);
});
