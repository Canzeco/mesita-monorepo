// timingSafeEqual guards every secret compare (bearer keys, agent secret, webhook HMACs).

import { assertEquals } from "jsr:@std/assert@1";
import { timingSafeEqual } from "./timing-safe-equal.ts";

Deno.test("timingSafeEqual: equal strings are equal", () => {
  assertEquals(timingSafeEqual("s3cret-value", "s3cret-value"), true);
});

Deno.test("timingSafeEqual: same length, different content is not equal", () => {
  assertEquals(timingSafeEqual("s3cret-value", "s3cret-valuf"), false);
  assertEquals(timingSafeEqual("a", "b"), false);
});

Deno.test("timingSafeEqual: different lengths are not equal", () => {
  assertEquals(timingSafeEqual("secret", "secret!"), false);
  assertEquals(timingSafeEqual("", "x"), false);
});
