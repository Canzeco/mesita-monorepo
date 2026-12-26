// EMAIL_RE is the one email shape behind the admin grant and revoke doors, the
// team invite, the payout email and the contact form: looser lets a non-address
// become an admin or invite target, stricter refuses a real one.
// isUuid guards the doors: a looser shape lets a bad id reach a uuid cast
// (a 500 instead of the door's 400), a stricter one refuses a real id.
import { assertEquals } from "jsr:@std/assert@1";
import { EMAIL_RE, isUuid, readEmail, UUID_RE } from "./input.ts";
import { isUuid as isUuidFromPlaces } from "../places/place-id.ts";

const ID = "3f2b8c1e-9a4d-4e7f-b6a1-0c5d2e8f7a90";

Deno.test("isUuid takes the 8-4-4-4-12 hex shape in any case, any version", () => {
  assertEquals(isUuid(ID), true);
  assertEquals(isUuid(ID.toUpperCase()), true);
  assertEquals(isUuid("00000000-0000-0000-0000-000000000000"), true);
  assertEquals(isUuid("ffffffff-ffff-ffff-ffff-ffffffffffff"), true);
});

Deno.test("isUuid refuses anything Postgres' uuid cast could choke on or that is not the whole string", () => {
  for (
    const bad of [
      "",
      ` ${ID}`,
      `${ID} `,
      `${ID}\n`,
      `x\n${ID}`,
      `{${ID}}`,
      ID.replaceAll("-", ""),
      ID.slice(0, -1),
      `${ID}0`,
      ID.replace("3", "g"),
      `${ID}' or 1=1`,
    ]
  ) assertEquals(isUuid(bad), false, JSON.stringify(bad));
  for (const bad of [null, undefined, 0, {}, [ID], new String(ID)]) {
    assertEquals(isUuid(bad), false);
  }
});

Deno.test("UUID_RE keeps no state between tests and place-id re-exports the same isUuid", () => {
  assertEquals(UUID_RE.flags, "i");
  assertEquals(UUID_RE.test(ID) && UUID_RE.test(ID), true);
  assertEquals(isUuidFromPlaces, isUuid);
});

Deno.test("EMAIL_RE takes something@something.something with no spaces, the whole string", () => {
  for (
    const ok of [
      "a@b.c",
      "Ana.Perez+mesita@Mail.Example.MX",
      "a@b..c",
      "ñ@correo.mx",
      "a@b.c.",
    ]
  ) {
    assertEquals(EMAIL_RE.test(ok), true, ok);
  }
  for (
    const bad of [
      "",
      "a",
      "a@b",
      "@b.c",
      "a@.c",
      "a@b.",
      "a@@b.c",
      "a@b@c.d",
      "a b@c.d",
      " a@b.c",
      "a@b.c ",
      "a@b.c\n",
      "x\na@b.c",
      "a@b.c\tx",
    ]
  ) assertEquals(EMAIL_RE.test(bad), false, JSON.stringify(bad));
});

Deno.test("EMAIL_RE keeps no state between callers", () => {
  assertEquals(EMAIL_RE.flags, "");
  assertEquals(EMAIL_RE.test("a@b.c") && EMAIL_RE.test("a@b.c"), true);
});

Deno.test("readEmail trims and lowercases, and is null for a non-string or a non-address", () => {
  assertEquals(readEmail("  Ana@Mesita.AI \n"), "ana@mesita.ai");
  for (
    const bad of [
      null,
      undefined,
      0,
      {},
      ["a@b.c"],
      "",
      "   ",
      "ana",
      "ana@mesita",
      "a na@mesita.ai",
    ]
  ) {
    assertEquals(readEmail(bad), null, JSON.stringify(bad));
  }
});
