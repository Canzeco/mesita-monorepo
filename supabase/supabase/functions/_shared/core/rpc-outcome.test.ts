import { assertEquals } from "jsr:@std/assert@1";
import { readOutcome } from "./rpc-outcome.ts";

Deno.test("readOutcome: the jsonb answer", () => {
  assertEquals(readOutcome({ ok: true, code: "written" }), { ok: true, code: "written" });
  assertEquals(readOutcome({ ok: false, code: "stale" }), { ok: false, code: "stale" });
  assertEquals(readOutcome({ ok: true }), { ok: true, code: "ok" });
  assertEquals(readOutcome({ ok: false }), { ok: false, code: "refused" });
});

Deno.test("readOutcome: anything else is refused, never a yes", () => {
  assertEquals(readOutcome(true), { ok: false, code: "refused" });
  assertEquals(readOutcome("verified"), { ok: false, code: "refused" });
  assertEquals(readOutcome(null), { ok: false, code: "refused" });
});
