// MESITA-7114 (money): Mesita makes no refunds. No function offers one, to
// staff, a place or a guest, in the repo or in config.toml.
import { assertEquals } from "jsr:@std/assert@1";

const functionsDir = new URL("../../", import.meta.url);

Deno.test("no refund function exists", async () => {
  const doors: string[] = [];
  for await (const e of Deno.readDir(functionsDir)) {
    if (e.isDirectory && e.name.includes("refund")) doors.push(e.name);
  }
  assertEquals(doors, []);
  const config = await Deno.readTextFile(new URL("../config.toml", functionsDir));
  assertEquals(config.match(/^\[functions\..*refund.*\]$/gm), null);
});
