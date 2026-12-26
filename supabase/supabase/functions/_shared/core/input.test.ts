// isUuid guards the doors: a looser shape lets a bad id reach a uuid cast
// (a 500 instead of the door's 400), a stricter one refuses a real id.
import { assertEquals } from "jsr:@std/assert@1";
import { isUuid, UUID_RE } from "./input.ts";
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
  for (const bad of [null, undefined, 0, {}, [ID], new String(ID)]) assertEquals(isUuid(bad), false);
});

Deno.test("UUID_RE keeps no state between tests and place-id re-exports the same isUuid", () => {
  assertEquals(UUID_RE.flags, "i");
  assertEquals(UUID_RE.test(ID) && UUID_RE.test(ID), true);
  assertEquals(isUuidFromPlaces, isUuid);
});
