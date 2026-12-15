// Timing's periods live in three places (MESITA-5421): the server's
// local-time.ts, the admin's catalog.ts (Vercel's root is the app, so it
// cannot import this package) and the SQL functions the ranking reads. This
// pins them equal, so the box in Admin › Discovery shows what ranks.
import { assert, assertEquals } from "jsr:@std/assert@1";
import { TIMING_PERIOD_HOURS } from "../core/local-time.ts";
import { TIMING_FLOOR } from "./pipeline-signals-score.ts";

function numbers(text: string, start: string, end: string): number[] {
  const a = text.indexOf(start);
  assert(a >= 0, `missing ${start}`);
  const b = text.indexOf(end, a + start.length);
  assert(b > a, `missing ${end} after ${start}`);
  return text.slice(a + start.length, b).split(",").map((v) => v.trim()).filter(Boolean).map(Number);
}

Deno.test("Timing periods: the fourth powers 1 to 4 after this hour", () => {
  assertEquals([...TIMING_PERIOD_HOURS], [1, 16, 81, 256]);
});

Deno.test("Timing periods: the admin's copy and the SQL functions match the server's", async () => {
  const admin = await Deno.readTextFile(
    new URL("../../../../../apps/web-admin/src/app/(app)/filters-config/catalog.ts", import.meta.url),
  );
  assertEquals(numbers(admin, "export const TIMING_PERIOD_HOURS: readonly number[] = [", "];"), [...TIMING_PERIOD_HOURS]);

  // The newest migration that defines the function is the live one.
  const dir = new URL("../../../migrations/", import.meta.url);
  const files: string[] = [];
  for await (const f of Deno.readDir(dir)) if (f.name.endsWith(".sql")) files.push(f.name);
  // Each piece is read from the newest migration that defines it: the spans,
  // discovery_availability (MESITA-6217) and the ranking's floor.
  let periods: string | null = null;
  let avail: string | null = null;
  let sql: string | null = null;
  for (const name of files.sort().reverse()) {
    const text = await Deno.readTextFile(new URL(name, dir));
    if (!periods && text.includes("function public.discovery_timing_periods()")) periods = text;
    if (!avail && text.includes("function public.discovery_availability(")) avail = text;
    if (!sql && text.includes("power(greatest(coalesce(x.avail, 0)")) sql = text;
    if (periods && avail && sql) break;
  }
  assert(periods, "no migration defines discovery_timing_periods()");
  assert(avail, "no migration defines discovery_availability()");
  assert(sql, "no migration holds the Timing floor");
  const body = periods.slice(periods.indexOf("function public.discovery_timing_periods()"));
  assertEquals(numbers(body, "select array[", "]::int[]"), [...TIMING_PERIOD_HOURS]);
  // p0 is this hour's Rush when open, like local-time.ts rushAt(0).
  assert(avail.includes("then p_weights[(h0 % 168) + 1] / rush_normal else 0"));
  // The ranking's floor is the server's.
  // (The live ranking reads its exponents into v_ variables since MESITA-5510.)
  for (const lane of ["organic", "ad"]) {
    assert(
      new RegExp(`power\\(greatest\\(coalesce\\(x\\.avail, 0\\), ${TIMING_FLOOR}\\), [pv]_${lane}_timing_exp\\)`).test(sql),
      `the ${lane} Timing floor is not ${TIMING_FLOOR}`,
    );
  }
});
