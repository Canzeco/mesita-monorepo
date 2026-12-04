import { assertEquals } from "jsr:@std/assert@1";
import { readOutcome } from "./rpc-outcome.ts";

Deno.test("readOutcome: the jsonb answer", () => {
  assertEquals(readOutcome({ ok: true, code: "written" }, "written"), { ok: true, code: "written" });
  assertEquals(readOutcome({ ok: false, code: "stale" }), { ok: false, code: "stale" });
  assertEquals(readOutcome({ ok: true }), { ok: true, code: "ok" });
  assertEquals(readOutcome({ ok: false }), { ok: false, code: "refused" });
});

Deno.test("readOutcome: the older scalar answers", () => {
  assertEquals(readOutcome(true), { ok: true, code: "ok" });
  assertEquals(readOutcome(false), { ok: false, code: "refused" });
  assertEquals(readOutcome("verified", "verified"), { ok: true, code: "verified" });
  assertEquals(readOutcome("place_limit"), { ok: false, code: "place_limit" });
  assertEquals(readOutcome(null), { ok: false, code: "refused" });
});
