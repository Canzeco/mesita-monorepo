import { assertEquals, assertRejects } from "jsr:@std/assert@1";
import type { SupabaseClient } from "jsr:@supabase/supabase-js@2";
import { matchesKind, readMapKind, readPartnerIds } from "./map-kind.ts";
import { CatalogReadError } from "./area-read.ts";

Deno.test("the Guide's filter: a place that is both answers to either, and never to everyone else (MESITA-8161)", () => {
  const both = { premier: true, partner: true };
  const neither = { premier: false, partner: false };
  assertEquals([matchesKind("premier", both), matchesKind("partner", both), matchesKind("other", both)], [true, true, false]);
  assertEquals([matchesKind("premier", neither), matchesKind("partner", neither), matchesKind("other", neither)], [false, false, true]);
  assertEquals([readMapKind("partner"), readMapKind("all"), readMapKind(undefined)], ["partner", null, null]);
});

Deno.test("a failed Partner read is the map's error, never a map with no Partners (MESITA-8161)", async () => {
  const query = {
    select: () => query,
    eq: () => query,
    order: () => query,
    range: () => Promise.resolve({ data: null, error: { code: "57014", message: "timeout" } }),
  };
  await assertRejects(() => readPartnerIds({ from: () => query } as unknown as SupabaseClient), CatalogReadError);
});
