// business-place-create (MESITA-3112): an owner's "Add and claim" spends
// Google money only after the per-person quota, and a create never grants the
// place (created ≠ owned; the claim review does that).
import { assert } from "jsr:@std/assert@1";

// The flow is handleCreatePlace (lookup → gate → create) with
// businessCreateGate as the gate (MESITA-5448).
const strip = (src: string) => src.split("\n").filter((l) => !l.trim().startsWith("//")).join("\n");
const read = (path: string) => Deno.readTextFile(new URL(path, import.meta.url)).then(strip);
const INDEX = await read("../../business-place-create/index.ts");
const HANDLER = await read("../places/create-place-handler.ts");
const GATE = await read("./create-place-gate.ts");
const code = INDEX + HANDLER + GATE;

Deno.test("an existing place answers before the quota; the quota runs before the create", () => {
  const get = HANDLER.indexOf("findPlaceByGooglePlaceId(admin");
  const gate = HANDLER.indexOf("options.gate()");
  const create = HANDLER.indexOf("createMinimalPlace({");
  assert(get > 0 && gate > 0 && create > 0, "all three calls are present");
  assert(get < gate, "an existing place opens without spending quota");
  assert(gate < create, "the quota is metered before any Google spend");
  assert(INDEX.includes('lookup: "await"'), "business looks the id up first");
  assert(INDEX.includes("gate: () => businessCreateGate("), "business's gate is the quota gate");
  assert(GATE.includes("consumeDailyAddSlot(admin, user.id)"), "the gate takes the daily add limit");
});

Deno.test("a create never writes place_members", () => {
  assert(!code.includes("place_members"), "created ≠ owned");
  assert(!code.includes("place_verification_approve"), "no auto-approval");
});
