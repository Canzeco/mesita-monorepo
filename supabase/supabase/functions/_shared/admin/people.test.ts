import { assertEquals } from "jsr:@std/assert@1";
import { afterNewest, readAllPages } from "./people.ts";
import { readKeyset } from "./read-capped.ts";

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

Deno.test("readKeyset: pages by the last row's key, and a failed page is never a short list (MESITA-6203)", async () => {
  const all = [1, 2, 3, 4, 5];
  const seen: Array<number | null> = [];
  const read = (after: number | null, limit: number) => {
    seen.push(after);
    return Promise.resolve({ data: all.filter((n) => after === null || n > after).slice(0, limit), error: null });
  };
  assertEquals(await readKeyset(read, 2), all);
  assertEquals(seen, [null, 2, 4]);
  let failed = false;
  try {
    await readKeyset((after: number | null) => Promise.resolve(after === null ? { data: [1, 2], error: null } : { data: null, error: { message: "down" } }), 2);
  } catch {
    failed = true;
  }
  assertEquals(failed, true);
});

Deno.test("afterNewest: continues a newest-first read after a (created_at, id) key", () => {
  assertEquals(
    afterNewest({ created_at: "2026-12-05T10:00:00.123456+00:00", id: "u1" }),
    'created_at.lt."2026-12-05T10:00:00.123456+00:00",and(created_at.eq."2026-12-05T10:00:00.123456+00:00",id.lt."u1")',
  );
});
