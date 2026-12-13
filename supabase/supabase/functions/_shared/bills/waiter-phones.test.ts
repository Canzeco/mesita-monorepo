// MESITA-6780 (auth): the pairing link and the phone keys.
import { assert, assertEquals } from "jsr:@std/assert@1";
import { checkPairToken, hashPhoneKey, mintPairToken, mintPhoneKey, PAIR_TTL_SEC, PHONE_KEYS_MAX, readPhoneKeys, readPhoneLabel } from "./waiter-phones.ts";

const PLACE = "33333333-3333-4333-8333-333333333333";

Deno.test("a pairing link holds for 15 minutes, for its place, under its own secret", async () => {
  const now = Date.now();
  const { token } = await mintPairToken("s", PLACE, now);
  assertEquals((await checkPairToken("s", token, now))?.placeId, PLACE);
  assertEquals(await checkPairToken("other", token, now), null);
  assertEquals(await checkPairToken("s", token, now + PAIR_TTL_SEC * 1000 + 1000), null);
  assertEquals(await checkPairToken("s", token.replace(PLACE, "44444444-4444-4444-8444-444444444444"), now), null);
  assertEquals(await checkPairToken("s", 42, now), null);
});

Deno.test("phone keys: well-shaped, deduplicated, capped; the hash never equals the key", async () => {
  const k = mintPhoneKey();
  assertEquals(readPhoneKeys([k, k, "x", 3]), [k]);
  assertEquals(readPhoneKeys("nope"), []);
  assertEquals(readPhoneKeys(Array.from({ length: 30 }, mintPhoneKey)).length, PHONE_KEYS_MAX);
  const h = await hashPhoneKey(k);
  assert(/^[0-9a-f]{64}$/.test(h) && h !== k);
});

Deno.test("a phone's label is trimmed and capped, with a default", () => {
  assertEquals(readPhoneLabel("  Bar   iPhone "), "Bar iPhone");
  assertEquals(readPhoneLabel(""), "Waiter phone");
  assertEquals(readPhoneLabel("x".repeat(99)).length, 40);
});
