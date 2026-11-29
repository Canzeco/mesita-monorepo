// The waiter's sign-in try key (MESITA-3306, MESITA-3535): a forged header
// must never change the key, or a lock can be dodged.
// MESITA-5239: the waiter's charge tests went with the charge.
import { assertEquals, assertNotEquals } from "jsr:@std/assert@1";
import { clientAddress, staffTryKey } from "./charge.ts";

Deno.test("clientAddress: x-forwarded-for is client-written, so it never changes the hash", async () => {
  const plain = new Headers({ "cf-connecting-ip": "203.0.113.7" });
  const forged = new Headers({ "cf-connecting-ip": "203.0.113.7", "x-forwarded-for": "6.6.6.6" });
  assertEquals(clientAddress(forged), "203.0.113.7");
  assertEquals(await staffTryKey("k", clientAddress(plain)), await staffTryKey("k", clientAddress(forged)));
  assertEquals(clientAddress(new Headers({ "x-real-ip": "198.51.100.9", "x-forwarded-for": "1.1.1.1" })), "198.51.100.9");
  assertEquals(clientAddress(new Headers({ "x-forwarded-for": "1.1.1.1" })), "unknown");
  assertNotEquals(await staffTryKey("k", "203.0.113.7"), await staffTryKey("other", "203.0.113.7"));
});
