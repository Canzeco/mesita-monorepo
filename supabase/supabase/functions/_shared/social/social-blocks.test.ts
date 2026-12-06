import { assertEquals } from "jsr:@std/assert@1";
import type { SupabaseClient } from "jsr:@supabase/supabase-js@2";
import { isBlockedBetween, otherSides, readBlockedMembers } from "./social-blocks.ts";

const V = "viewer";

Deno.test("otherSides: a block hides both ways", () => {
  const hidden = otherSides([
    { consumer_id: V, blocked_id: "a" },
    { consumer_id: "b", blocked_id: V },
  ], V);
  assertEquals([...hidden].sort(), ["a", "b"]);
});

function fake(result: { data: unknown; error: { message: string } | null }): SupabaseClient {
  const chain: Record<string, unknown> = {};
  chain.select = () => chain;
  chain.or = () => chain;
  chain.limit = () => Promise.resolve(result);
  return { from: () => chain } as unknown as SupabaseClient;
}

Deno.test("readBlockedMembers fails closed when the read fails", async () => {
  const res = await readBlockedMembers(fake({ data: null, error: { message: "boom" } }), V);
  assertEquals(res.ok, false);
});

Deno.test("readBlockedMembers returns the other sides", async () => {
  const res = await readBlockedMembers(fake({ data: [{ consumer_id: "x", blocked_id: V }], error: null }), V);
  assertEquals(res.ok && [...res.hidden], ["x"]);
});

Deno.test("isBlockedBetween: a failed read is an error, a row is a block", async () => {
  assertEquals((await isBlockedBetween(fake({ data: null, error: { message: "boom" } }), V, "m")).ok, false);
  assertEquals(await isBlockedBetween(fake({ data: [{ consumer_id: "m" }], error: null }), V, "m"), { ok: true, blocked: true });
  assertEquals(await isBlockedBetween(fake({ data: [], error: null }), V, "m"), { ok: true, blocked: false });
});
