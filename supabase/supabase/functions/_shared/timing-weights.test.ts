// Timing's hour weights live in three places (MESITA-5408): the server's
// local-time.ts, the admin's catalog.ts (Vercel's root is the app, so it
// cannot import this package) and the SQL function the ranking reads. This
// pins them equal, so the box in Admin › Discovery shows what ranks.
import { assert, assertEquals } from "jsr:@std/assert@1";
import { TIMING_HOUR_WEIGHTS } from "./local-time.ts";

function numbers(text: string, start: string, end: string): number[] {
  const a = text.indexOf(start);
  assert(a >= 0, `missing ${start}`);
  const b = text.indexOf(end, a + start.length);
  assert(b > a, `missing ${end} after ${start}`);
  return text.slice(a + start.length, b).split(",").map((v) => v.trim()).filter(Boolean).map(Number);
}

Deno.test("Timing hour weights: 168 values, 1 now, never rising, never under 0.15", () => {
  assertEquals(TIMING_HOUR_WEIGHTS.length, 168);
  assertEquals(TIMING_HOUR_WEIGHTS[0], 1);
  assertEquals(TIMING_HOUR_WEIGHTS[167], 0.15);
  TIMING_HOUR_WEIGHTS.forEach((w, i) => assert(i === 0 || w <= TIMING_HOUR_WEIGHTS[i - 1], `hour ${i} rises`));
});

Deno.test("Timing hour weights: the admin's copy and the SQL function match the server's", async () => {
  const admin = await Deno.readTextFile(
    new URL("../../../../apps/web-admin/src/app/(app)/filters-config/catalog.ts", import.meta.url),
  );
  assertEquals(numbers(admin, "export const TIMING_HOUR_WEIGHTS: readonly number[] = [", "];"), [...TIMING_HOUR_WEIGHTS]);

  // The newest migration that defines the function is the live one.
  const dir = new URL("../../migrations/", import.meta.url);
  const files: string[] = [];
  for await (const f of Deno.readDir(dir)) if (f.name.endsWith(".sql")) files.push(f.name);
  let sql: string | null = null;
  for (const name of files.sort().reverse()) {
    const text = await Deno.readTextFile(new URL(name, dir));
    if (text.includes("function public.discovery_timing_weights()")) {
      sql = text;
      break;
    }
  }
  assert(sql, "no migration defines discovery_timing_weights()");
  const body = sql.slice(sql.indexOf("function public.discovery_timing_weights()"));
  assertEquals(numbers(body, "select array[", "]::double precision[]"), [...TIMING_HOUR_WEIGHTS]);
});
