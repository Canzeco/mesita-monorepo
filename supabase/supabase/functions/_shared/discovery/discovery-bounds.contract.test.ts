// The admin's Discovery bounds and defaults twin the server's (MESITA-2338).
// apps/web-admin cannot import this package (Vercel's root is the app), so
// catalog.ts keeps its own copies; this pins them, so a server clamp and an
// admin field can never disagree on what a value may be.
import { assertEquals } from "jsr:@std/assert@1";
import { DEEP_LIMIT_MAX, DEEP_LIMIT_MIN, DEFAULT_DEEP } from "./discovery-config.ts";

const admin = await Deno.readTextFile(
  new URL("../../../../../apps/web-admin/src/app/(app)/filters-config/catalog.ts", import.meta.url),
);

function constant(name: string): number {
  const m = admin.match(new RegExp(`export const ${name} = ([0-9_.]+);`));
  if (!m) throw new Error(`catalog.ts has no ${name}`);
  return Number(m[1].replaceAll("_", ""));
}

Deno.test("Deep box bounds and defaults match the server", () => {
  assertEquals(constant("DEEP_LIMIT_MIN"), DEEP_LIMIT_MIN);
  assertEquals(constant("DEEP_LIMIT_MAX"), DEEP_LIMIT_MAX);
  const m = admin.match(/export const DEFAULT_DEEP: DeepConfig = \{ limit: (\d+), minSimilarity: ([0-9.]+) \};/);
  assertEquals(m ? { limit: Number(m[1]), minSimilarity: Number(m[2]) } : null, DEFAULT_DEEP);
});

// MESITA-7432: the feed table's type, defaults and bounds are the same text in
// both files, so no cell can save a value the server would change.
Deno.test("the feed table's defaults and bounds match the server's (MESITA-7432)", async () => {
  const [server, console_] = await Promise.all([
    Deno.readTextFile(new URL("./discovery-feed-params.ts", import.meta.url)),
    Deno.readTextFile(new URL("../../../../../apps/web-admin/src/app/(app)/filters-config/catalog-feeds.ts", import.meta.url)),
  ]);
  for (const name of ["type FeedParams =", "const DEFAULT_FEEDS:", "const FEED_BOUNDS:"]) {
    const block = (src: string) => src.match(new RegExp(`export ${name}[\\s\\S]*?\\n\\};`))?.[0] ?? null;
    const want = block(server);
    assertEquals(want !== null, true, name);
    assertEquals(block(console_), want, name);
  }
});
