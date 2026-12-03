// Timing's periods live in three places (MESITA-5421): the server's
// local-time.ts, the admin's catalog.ts (Vercel's root is the app, so it
// cannot import this package) and the SQL functions the ranking reads. This
// pins them equal, so the box in Admin › Discovery shows what ranks.
import { assert, assertEquals } from "jsr:@std/assert@1";
import { TIMING_OPEN_NOW, TIMING_PERIOD_HOURS } from "../core/local-time.ts";
import { TIMING_FLOOR } from "./pipeline-signals.ts";

function numbers(text: string, start: string, end: string): number[] {
  const a = text.indexOf(start);
  assert(a >= 0, `missing ${start}`);
  const b = text.indexOf(end, a + start.length);
  assert(b > a, `missing ${end} after ${start}`);
  return text.slice(a + start.length, b).split(",").map((v) => v.trim()).filter(Boolean).map(Number);
}

Deno.test("Timing periods: the cubes 1 to 5 after this hour, open now reads 2", () => {
  assertEquals([...TIMING_PERIOD_HOURS], [1, 8, 27, 64, 125]);
  assertEquals(TIMING_OPEN_NOW, 2);
});

Deno.test("Timing periods: the admin's copy and the SQL functions match the server's", async () => {
  const admin = await Deno.readTextFile(
    new URL("../../../../../apps/web-admin/src/app/(app)/filters-config/catalog.ts", import.meta.url),
  );
  assertEquals(numbers(admin, "export const TIMING_PERIOD_HOURS: readonly number[] = [", "];"), [...TIMING_PERIOD_HOURS]);
  assertEquals(numbers(admin, "export const TIMING_OPEN_NOW = ", ";"), [TIMING_OPEN_NOW]);

  // The newest migration that defines the function is the live one.
  const dir = new URL("../../../migrations/", import.meta.url);
  const files: string[] = [];
  for await (const f of Deno.readDir(dir)) if (f.name.endsWith(".sql")) files.push(f.name);
  let sql: string | null = null;
  for (const name of files.sort().reverse()) {
    const text = await Deno.readTextFile(new URL(name, dir));
    if (text.includes("function public.discovery_timing_periods()")) {
      sql = text;
      break;
    }
  }
  assert(sql, "no migration defines discovery_timing_periods()");
  const body = sql.slice(sql.indexOf("function public.discovery_timing_periods()"));
  assertEquals(numbers(body, "select array[", "]::int[]"), [...TIMING_PERIOD_HOURS]);
  assertEquals(numbers(sql, "open_now constant double precision := ", ";"), [TIMING_OPEN_NOW]);
  // The ranking's floor is the server's.
  assert(sql.includes(`power(greatest(coalesce(x.avail, 0), ${TIMING_FLOOR}), p_organic_timing_exp)`));
  assert(sql.includes(`power(greatest(coalesce(x.avail, 0), ${TIMING_FLOOR}), p_ad_timing_exp)`));
});
