import { assertEquals } from "jsr:@std/assert@1";
import { readAllPages } from "./people.ts";

Deno.test("readAllPages: reads past one page, and a failed page is never a short list (MESITA-4912)", async () => {
  const all = [1, 2, 3, 4, 5];
  const read = (from: number, to: number) => Promise.resolve({ data: all.slice(from, to + 1), error: null });
  assertEquals(await readAllPages(read, 2), all);
  let failed = false;
  try {
    await readAllPages((from) => Promise.resolve(from === 0 ? { data: [1, 2], error: null } : { data: null, error: { message: "down" } }), 2);
  } catch {
    failed = true;
  }
  assertEquals(failed, true);
});
