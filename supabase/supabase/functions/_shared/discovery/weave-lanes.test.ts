// MESITA-7432: one Premier slot after every N regular places, each place once.
import { assertEquals } from "jsr:@std/assert@1";
import { weaveFeed } from "./pipeline-signals-weave.ts";

const regular = ["a", "b", "c", "d", "p", "e", "q"];

Deno.test("weaveFeed: a slot after every N regular places, filled by the best Premier place left, else by a regular one", () => {
  const slotted = ["p", "a", "b", "q", "c", "d", "e"];
  const out = weaveFeed(regular, slotted, new Set(["p", "q"]), 2, 3);
  assertEquals(out.order, ["a", "b", "p", "c", "d", "q", "e"]);
  assertEquals(out.adIds, ["p", "q"]);
  assertEquals(out.weaves, [3, 3, 1]);
  // b beats q for the first slot: the slot holds the next regular place.
  const late = weaveFeed(regular, ["b", "c", "d", "p", "q", "a", "e"], new Set(["p", "q"]), 1, 10);
  assertEquals(late.order, ["a", "b", "c", "d", "p", "q", "e"]);
  assertEquals(late.adIds, ["q"]);
  assertEquals(new Set(late.order).size, regular.length);
});

Deno.test("weaveFeed: every 0 is the regular order with no slot", () => {
  const out = weaveFeed(regular, ["p", "q"], new Set(["p", "q"]), 0, 10);
  assertEquals([out.order, out.adIds, out.weaves], [regular, [], [7]]);
});
