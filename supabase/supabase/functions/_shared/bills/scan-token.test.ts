// Auth (MESITA-5464): the waiter's scan token is one place's, signed, and ends.
// MESITA-6209: it carries the place's epoch, signed with SCAN_TOKEN_SECRET.
import { assert, assertEquals, assertRejects } from "jsr:@std/assert@1";
import { checkScanToken, mintScanToken, readScanEpoch, SCAN_TOKEN_MAX, scanTokenSecret } from "./scan-token.ts";

const PLACE = "00000000-0000-4000-8000-000000000001";
const OTHER = "00000000-0000-4000-8000-000000000002";
const NOW = 1_790_000_000_000;

Deno.test("a scan token is good for its place, for three hours", async () => {
  const t = await mintScanToken("key", PLACE, 0, NOW);
  assert(t.length <= SCAN_TOKEN_MAX);
  assert(await checkScanToken("key", PLACE, t, NOW));
  assert(await checkScanToken("key", PLACE, t, NOW + 3 * 3600_000 - 1000));
  assertEquals(await checkScanToken("key", PLACE, t, NOW + 3 * 3600_000), null);
});

Deno.test("a scan token is refused for another place, another key, or edited", async () => {
  const t = await mintScanToken("key", PLACE, 0, NOW);
  assertEquals(await checkScanToken("key", OTHER, t, NOW), null);
  assertEquals(await checkScanToken("other", PLACE, t, NOW), null);
  assertEquals(await checkScanToken("key", OTHER, t.replace(PLACE, OTHER), NOW), null);
  assertEquals(await checkScanToken("key", PLACE, t.slice(0, -1) + (t.endsWith("A") ? "B" : "A"), NOW), null);
  for (const bad of [null, 5, "", "w2.x", "s1.1790010800.00000000-0000-4000-8000-000000000001.AAAAAAAAAAAAAAAAAAAAAA.AAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAA", "x".repeat(SCAN_TOKEN_MAX + 1)]) assertEquals(await checkScanToken("key", PLACE, bad, NOW), null);
});

Deno.test("MESITA-6209: the token carries its epoch and the epoch is signed", async () => {
  const t = await mintScanToken("key", PLACE, 7, NOW);
  assert(t.length <= SCAN_TOKEN_MAX);
  assertEquals((await checkScanToken("key", PLACE, t, NOW))?.epoch, 7);
  // Editing the epoch in the token breaks the MAC: a revoked phone cannot rewrite it.
  assertEquals(await checkScanToken("key", PLACE, t.replace(`${PLACE}.7.`, `${PLACE}.8.`), NOW), null);
  assertEquals(await checkScanToken("key", PLACE, t.replace(`${PLACE}.7.`, `${PLACE}.0.`), NOW), null);
});

Deno.test("MESITA-6209: the secret is SCAN_TOKEN_SECRET, else the service key; a place with no epoch row is at 0", async () => {
  const was = Deno.env.get("SCAN_TOKEN_SECRET");
  try {
    Deno.env.delete("SCAN_TOKEN_SECRET");
    assertEquals(scanTokenSecret("service"), "service");
    Deno.env.set("SCAN_TOKEN_SECRET", "dedicated");
    assertEquals(scanTokenSecret("service"), "dedicated");
  } finally {
    if (was === undefined) Deno.env.delete("SCAN_TOKEN_SECRET");
    else Deno.env.set("SCAN_TOKEN_SECRET", was);
  }
  const db = (data: unknown, error: unknown = null) =>
    ({ from: () => ({ select: () => ({ eq: () => ({ maybeSingle: () => Promise.resolve({ data, error }) }) }) }) }) as never;
  assertEquals(await readScanEpoch(db(null), PLACE), 0);
  assertEquals(await readScanEpoch(db({ epoch: 3 }), PLACE), 3);
  await assertRejects(() => readScanEpoch(db(null, { message: "down" }), PLACE), Error, "place_scan_epochs");
});
