// MESITA-5641: Admin › Reservations keeps a hand copy of RETRY_SEED and
// RETRY_BOUNDS (apps/web-admin/.../reservations-config/catalog.ts). The page
// saves the whole config, so a copy that drifted would read a valid stored
// number as out of range, show the seed, and write the seed over the live
// number on the next save. This pins the copy from this side; the page's
// catalog.test.ts pins it from the other (each package's CI runs on its own
// folder).

import { assert, assertEquals } from "jsr:@std/assert@1";
import { RETRY_BOUNDS, RETRY_SEED } from "./reservations-config.ts";

const ADMIN_CATALOG = new URL(
  "../../../../../apps/web-admin/src/app/(app)/reservations-config/catalog.ts",
  import.meta.url,
);

/** Every `name: number` pair inside the object literal assigned to `name`. */
function numbersIn(src: string, name: string): Record<string, number> {
  const start = src.search(new RegExp(`export const ${name}\\b[^=]*=\\s*\\{`));
  assert(start >= 0, `${name} not found in the admin catalog.ts`);
  const end = src.indexOf(";", start);
  const pairs = [...src.slice(start, end).matchAll(/(\w+):\s*(-?\d+(?:\.\d+)?)/g)];
  assert(pairs.length > 0, `parsed no number in ${name}: the pin would pass vacuously`);
  return Object.fromEntries(pairs.map((m) => [m[1], Number(m[2])]));
}

Deno.test("the admin page's RETRY_SEED and RETRY_BOUNDS equal the functions' own", async () => {
  const src = await Deno.readTextFile(ADMIN_CATALOG);
  assertEquals(numbersIn(src, "RETRY_SEED"), { ...RETRY_SEED });

  // Bounds are two { min, max } objects, read in the order they are written.
  const start = src.search(/export const RETRY_BOUNDS\b[^=]*=\s*\{/);
  assert(start >= 0, "RETRY_BOUNDS not found in the admin catalog.ts");
  const block = src.slice(start, src.indexOf(";", start));
  const bounds = Object.fromEntries(
    [...block.matchAll(/(\w+):\s*\{\s*min:\s*(-?\d+),\s*max:\s*(-?\d+)\s*\}/g)]
      .map((m) => [m[1], { min: Number(m[2]), max: Number(m[3]) }]),
  );
  assertEquals(bounds, {
    maxAttempts: { ...RETRY_BOUNDS.maxAttempts },
    expireBeforeMinutes: { ...RETRY_BOUNDS.expireBeforeMinutes },
  });
});
