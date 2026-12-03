// Auth (MESITA-5464): the waiter's scan token is one place's, signed, and ends.
import { assert, assertEquals } from "jsr:@std/assert@1";
import { checkScanToken, mintScanToken, SCAN_TOKEN_MAX } from "./scan-token.ts";

const PLACE = "00000000-0000-4000-8000-000000000001";
const OTHER = "00000000-0000-4000-8000-000000000002";
const NOW = 1_790_000_000_000;

Deno.test("a scan token is good for its place, for three hours", async () => {
  const t = await mintScanToken("key", PLACE, NOW);
  assert(t.length <= SCAN_TOKEN_MAX);
  assert(await checkScanToken("key", PLACE, t, NOW));
  assert(await checkScanToken("key", PLACE, t, NOW + 3 * 3600_000 - 1000));
  assertEquals(await checkScanToken("key", PLACE, t, NOW + 3 * 3600_000), null);
});

Deno.test("a scan token is refused for another place, another key, or edited", async () => {
  const t = await mintScanToken("key", PLACE, NOW);
  assertEquals(await checkScanToken("key", OTHER, t, NOW), null);
  assertEquals(await checkScanToken("other", PLACE, t, NOW), null);
  assertEquals(await checkScanToken("key", OTHER, t.replace(PLACE, OTHER), NOW), null);
  assertEquals(await checkScanToken("key", PLACE, t.slice(0, -1) + (t.endsWith("A") ? "B" : "A"), NOW), null);
  for (const bad of [null, 5, "", "w2.x", "x".repeat(SCAN_TOKEN_MAX + 1)]) assertEquals(await checkScanToken("key", PLACE, bad, NOW), null);
});
