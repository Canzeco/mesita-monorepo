// MESITA-6390: a flow belongs to the user it was minted for. The SQL writer
// (funnel_step, pinned by tests/database/funnel_events.test.sql) refuses a
// stranger's flow; here: the Edge Function then writes nothing on that flow
// and lands the step on a fresh flow of the caller's own.

import { assertEquals } from "jsr:@std/assert@1";
import { type FunnelWrite, type StepArgs, stepsOnFlow } from "./add-funnel.ts";

/** funnel_step's rules over an in-memory table. */
function fakeFunnel() {
  const rows: StepArgs[] = [];
  const write: FunnelWrite = (a) => {
    const flow = rows.filter((r) => r.flowId === a.flowId);
    if (flow.some((r) => r.userId !== a.userId)) return Promise.resolve("not_yours");
    if (flow.length === 0 && a.step !== "add_started") return Promise.resolve("unknown_flow");
    if (flow.some((r) => r.step === a.step)) return Promise.resolve("replayed");
    rows.push(a);
    return Promise.resolve("written");
  };
  return { rows, write };
}

const A = "00000000-0000-4000-8000-00000000000a";
const B = "00000000-0000-4000-8000-00000000000b";
const FLOW = "00000000-0000-4000-8000-0000000000f1";
const FRESH = "00000000-0000-4000-8000-0000000000f2";

Deno.test("another user's flow_id is never written: the step lands on a fresh flow of the caller's", async () => {
  const f = fakeFunnel();
  await f.write({ flowId: FLOW, userId: A, step: "add_started", door: "consumer" });
  const used = await stepsOnFlow(f.write, { sentFlowId: FLOW, userId: B, door: "consumer", steps: ["place_added"], mint: () => FRESH });
  assertEquals(used, FRESH);
  assertEquals(f.rows.filter((r) => r.flowId === FLOW).map((r) => r.step), ["add_started"]);
  assertEquals(f.rows.filter((r) => r.flowId === FRESH).map((r) => [r.userId, r.step]), [[B, "add_started"], [B, "place_added"]]);
});

Deno.test("the caller's own flow takes the step once; a replay writes nothing", async () => {
  const f = fakeFunnel();
  await f.write({ flowId: FLOW, userId: A, step: "add_started", door: "consumer" });
  for (let i = 0; i < 2; i++) {
    assertEquals(await stepsOnFlow(f.write, { sentFlowId: FLOW, userId: A, door: "consumer", steps: ["checkout_started"], mint: () => FRESH }), FLOW);
  }
  assertEquals(f.rows.map((r) => r.step), ["add_started", "checkout_started"]);
});

Deno.test("a made-up flow_id mints a fresh flow instead", async () => {
  const f = fakeFunnel();
  const used = await stepsOnFlow(f.write, { sentFlowId: FLOW, userId: A, door: "business", steps: ["place_added"], mint: () => FRESH });
  assertEquals(used, FRESH);
  assertEquals(f.rows.map((r) => [r.flowId, r.step]), [[FRESH, "add_started"], [FRESH, "place_added"]]);
});

Deno.test("a failed write never throws and never fails the add", async () => {
  const write: FunnelWrite = () => Promise.reject(new Error("db down"));
  assertEquals(await stepsOnFlow(write, { sentFlowId: null, userId: A, door: "consumer", steps: ["place_added"] }), null);
});
