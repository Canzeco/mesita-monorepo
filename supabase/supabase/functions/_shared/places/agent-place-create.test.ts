import { assertEquals } from "jsr:@std/assert@1";
import { requireInternalRequest } from "../core/request.ts";
import { AGENT_CREATE_MAX, agentCreateIds, agentPlaceCreate } from "./agent-place-create.ts";

// Auth + money: the agent create door spends Google money and writes the
// catalog, so it must refuse any caller without the internal bearer, and
// never carry more than AGENT_CREATE_MAX places.

Deno.env.set("SUPABASE_URL", "http://localhost:54321");
Deno.env.set("SUPABASE_ANON_KEY", "anon");
Deno.env.set("SUPABASE_SERVICE_ROLE_KEY", "sb_secret_test");

let creates = 0;
const create = () => {
  creates++;
  return Promise.resolve(new Response(JSON.stringify({ ok: true, place: { id: "p" } }), { status: 201 }));
};

// The door exactly as internal-agent-place-create/index.ts runs it.
async function call(headers: Record<string, string>, ids: unknown): Promise<Response> {
  const req = new Request("http://x/internal-agent-place-create", {
    method: "POST",
    headers: { "Content-Type": "application/json", ...headers },
    body: JSON.stringify({ googlePlaceIds: ids }),
  });
  const ctx = requireInternalRequest(req);
  if (ctx instanceof Response) return ctx;
  return await agentPlaceCreate(ctx, req, { create });
}

Deno.test("agent create refuses without the internal bearer and creates nothing", async () => {
  creates = 0;
  assertEquals((await call({}, ["ChIJa"])).status, 401);
  assertEquals((await call({ Authorization: "Bearer wrong" }, ["ChIJa"])).status, 403);
  const userJwt = `e30.${btoa(JSON.stringify({ role: "authenticated" }))}.sig`;
  assertEquals((await call({ Authorization: `Bearer ${userJwt}` }, ["ChIJa"])).status, 403);
  assertEquals(creates, 0);
});

Deno.test("agent create refuses more than the cap and creates nothing", async () => {
  creates = 0;
  const ids = Array.from({ length: AGENT_CREATE_MAX + 1 }, (_, i) => `ChIJ${i}`);
  assertEquals((await call({ Authorization: "Bearer sb_secret_test" }, ids)).status, 400);
  assertEquals(creates, 0);
  assertEquals(agentCreateIds([]).ok, false);
  assertEquals(agentCreateIds("a").ok, false);
  assertEquals(agentCreateIds([" a ", "a", "b"]), { ok: true, ids: ["a", "b"] });
});
