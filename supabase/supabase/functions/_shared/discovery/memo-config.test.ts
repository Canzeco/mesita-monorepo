import { assertEquals } from "jsr:@std/assert@1";
import { DEFAULT_MEMO_CONFIG, normalizeMemoConfig } from "./memo-config.ts";

Deno.test("normalizeMemoConfig: null/garbage falls back to empty greeting", () => {
  assertEquals(normalizeMemoConfig(null), DEFAULT_MEMO_CONFIG);
  assertEquals(normalizeMemoConfig({}), DEFAULT_MEMO_CONFIG);
  assertEquals(normalizeMemoConfig("x"), DEFAULT_MEMO_CONFIG);
});

Deno.test("normalizeMemoConfig: preserves saved greeting", () => {
  const out = normalizeMemoConfig({
    greeting: "Hola",
    instructions: "Be brief.",
  });
  assertEquals(out, { greeting: "Hola" });
});

Deno.test("normalizeMemoConfig: extra keys are dropped", () => {
  const out = normalizeMemoConfig({ greeting: "x", leftover: 1 });
  assertEquals(out.greeting, "x");
  assertEquals("leftover" in out, false);
});
