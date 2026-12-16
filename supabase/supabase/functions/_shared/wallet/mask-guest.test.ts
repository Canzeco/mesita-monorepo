import { assertEquals } from "jsr:@std/assert@1";
import { maskGuest } from "./mask-guest.ts";

Deno.test("maskGuest: the name when set, else two characters of the email's local part, never the email", () => {
  assertEquals(maskGuest("Ana Ruiz", "ana@example.com"), "Ana Ruiz");
  assertEquals(maskGuest("  ", "maria.lopez@example.com"), "ma•••");
  assertEquals(maskGuest(null, null), "Guest");
  assertEquals(maskGuest(null, "x@y.z"), "x•••");
});
