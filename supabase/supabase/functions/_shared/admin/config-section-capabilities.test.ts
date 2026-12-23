// The Rewards test places in a save (MESITA-7731): a list that is not place
// ids, or too long, is refused, and a save that does not send it keeps it
// (the write merges only `changes`).

import { assertEquals } from "jsr:@std/assert@1";
import { validateCapabilityChanges } from "./config-section-capabilities.ts";

const id = (n: number) => `11111111-2222-4333-8444-${String(n).padStart(12, "0")}`;

Deno.test("a switch saved by an older tab sends no list, so the stored one stays", () => {
  assertEquals(validateCapabilityChanges({ payments: false }), { ok: true, changes: { payments: false } });
});

Deno.test("the list: place ids only, each once, 20 at most, and empty clears it", () => {
  const list = (v: unknown) => validateCapabilityChanges({ rewards_test_places: v });
  assertEquals(list([id(1), id(1), id(2)]), { ok: true, changes: { rewards_test_places: [id(1), id(2)] } });
  assertEquals(list([]), { ok: true, changes: { rewards_test_places: [] } });
  for (const bad of ["x", null, true, [1], ["casa"], [null], Array.from({ length: 21 }, (_, i) => id(i))]) assertEquals(list(bad).ok, false);
});
