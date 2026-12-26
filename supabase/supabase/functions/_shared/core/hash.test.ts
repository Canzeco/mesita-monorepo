// Rows are stored under this hash: a changed byte orphans every pay code,
// tab token and signed-terms check, so the known vectors are pinned.
import { assertEquals } from "jsr:@std/assert@1";
import { sha256Hex } from "./hash.ts";

Deno.test("sha256Hex is the UTF-8 SHA-256 in lower-case hex", async () => {
  assertEquals(await sha256Hex(""), "e3b0c44298fc1c149afbf4c8996fb92427ae41e4649b934ca495991b7852b855");
  assertEquals(await sha256Hex("abc"), "ba7816bf8f01cfea414140de5dae2223b00361a396177a9cb410ff61f20015ad");
  assertEquals(await sha256Hex("é"), "4a99557e4033c3539de2eb65472017cad5f9557f7a0625a09f1c3f6e2ba69c4c");
});
