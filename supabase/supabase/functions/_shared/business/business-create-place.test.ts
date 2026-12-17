// business-place-create (MESITA-3112): an owner's "Add and claim" spends
// Google money only after the per-person quota, and a create never grants the
// place (created ≠ owned; the claim review does that).
import { assert, assertEquals } from "jsr:@std/assert@1";
import { json } from "../core/http.ts";
import { handleCreatePlace } from "../places/create-place-handler.ts";
import { fakeAdmin } from "../testing/fake-admin.ts";

// The flow is handleCreatePlace (lookup → gate → create) with
// businessCreateGate as the gate (MESITA-5448). MESITA-6171: the order is
// checked by running the flow and reading the recorded calls.
const strip = (src: string) => src.split("\n").filter((l) => !l.trim().startsWith("//")).join("\n");
const read = (path: string) => Deno.readTextFile(new URL(path, import.meta.url)).then(strip);
const INDEX = await read("../../business-place-create/index.ts");
const HANDLER = await read("../places/create-place-handler.ts");
const GATE = await read("./create-place-gate.ts");
const code = INDEX + HANDLER + GATE;

/** Runs the flow with a fake database and a recorded fetch (any Google call
 *  would pass through it), and answers the calls in the order they ran. */
async function run(existing: boolean, gateAnswer: "refuse" | "pass") {
  const calls: string[] = [];
  const admin = fakeAdmin({
    table: (op) => {
      calls.push(`${op.kind}:${op.table}`);
      return op.kind === "select" && existing ? { data: { id: "p1", slug: "s", name: "N", state: "active" } } : { data: null };
    },
  });
  const realFetch = globalThis.fetch;
  globalThis.fetch = () => {
    calls.push("fetch");
    return Promise.reject(new Error("no network in tests"));
  };
  try {
    const res = await handleCreatePlace({ admin: admin.client }, { googlePlaceId: "g1" }, {
      callerName: "business-place-create",
      lookup: "await",
      log: () => Promise.resolve(),
      gate: () => {
        calls.push("gate");
        return Promise.resolve(gateAnswer === "refuse" ? json({ ok: false, code: "limit" }, 429) : {});
      },
      reply: () => Promise.resolve(json({ ok: true }, 201)),
    }).catch(() => null);
    return { status: res?.status ?? null, calls };
  } finally {
    globalThis.fetch = realFetch;
  }
}

Deno.test("an existing place answers before the quota gate runs", async () => {
  const r = await run(true, "refuse");
  assertEquals(r.status, 200);
  assertEquals(r.calls.includes("gate"), false);
  assertEquals(r.calls.includes("fetch"), false);
});

Deno.test("a refusing quota gate stops the create: no Google call, no write", async () => {
  const r = await run(false, "refuse");
  assertEquals(r.status, 429);
  assertEquals(r.calls.filter((c) => c === "gate").length, 1);
  assertEquals(r.calls.includes("fetch"), false);
  assertEquals(r.calls.some((c) => c.startsWith("insert") || c.startsWith("update")), false);
});

Deno.test("a passing gate runs before any Google call or write", async () => {
  const r = await run(false, "pass");
  const gate = r.calls.indexOf("gate");
  assert(gate >= 0, "the gate ran");
  assertEquals(r.calls.slice(0, gate).filter((c) => c === "fetch" || c.startsWith("insert")), []);
});

Deno.test("each door wires its quota gate", () => {
  assert(INDEX.includes('lookup: "await"'), "business looks the id up first");
  assert(INDEX.includes("gate: () => businessCreateGate("), "business's gate is the quota gate");
  assert(GATE.indexOf("paymentRequired(") > 0 && GATE.indexOf("if (pay)") < GATE.indexOf("return { consumerId"), "a paid add never falls back to the free create (MESITA-7219)");
  assert(!GATE.includes("DailyAddSlot"), "the Business add takes no daily add limit (MESITA-6308)");
});

Deno.test("a create never writes place_members", () => {
  assert(!code.includes("place_members"), "created ≠ owned");
  assert(!code.includes("place_verification_approve"), "no auto-approval");
});
