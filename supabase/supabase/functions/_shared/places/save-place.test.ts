import { assertEquals } from "jsr:@std/assert@1";
import type { SupabaseClient } from "jsr:@supabase/supabase-js@2";
import { savePlaceData } from "./save-place.ts";

// A paid add refunds on a 4xx and retries on a 5xx (MESITA-6204): a database
// hiccup must never read as a refusal.

const place = {
  google_place_id: "g1",
  google_name: "Strana",
  google_maps_url: "https://maps.google.com/?cid=1",
};

type Reply = { data: unknown; error: { message: string; code?: string } | null };

function fakeAdmin(replies: { read: Reply; insert?: Reply }): SupabaseClient {
  const builder = (reply: () => Reply) => {
    const chain: Record<string, unknown> = {};
    for (const m of ["select", "eq", "neq", "single", "maybeSingle", "ilike", "like", "or", "limit", "order"]) {
      chain[m] = () => chain;
    }
    chain.then = (ok: (v: Reply) => unknown) => Promise.resolve(reply()).then(ok);
    return chain;
  };
  return {
    from() {
      return {
        select: () => builder(() => replies.read),
        insert: () => builder(() => replies.insert ?? { data: null, error: { message: "boom", code: "08006" } }),
        delete: () => builder(() => ({ data: null, error: null })),
        update: () => builder(() => ({ data: null, error: null })),
      };
    },
  } as unknown as SupabaseClient;
}

Deno.test("a failed already-onboarded read is a 500, not a pass-through", async () => {
  const out = await savePlaceData(fakeAdmin({ read: { data: null, error: { message: "timeout" } } }), place);
  assertEquals(out.ok, false);
  if (!out.ok) assertEquals(out.status, 500);
});

Deno.test("a database failure on the place insert is a 500 so the paid add retries", async () => {
  const out = await savePlaceData(
    fakeAdmin({
      read: { data: null, error: null },
      insert: { data: null, error: { message: "connection reset", code: "08006" } },
    }),
    place,
  );
  assertEquals(out.ok, false);
  if (!out.ok) assertEquals(out.status, 500);
});

Deno.test("missing spine fields stay a 400 refusal", async () => {
  const out = await savePlaceData(fakeAdmin({ read: { data: null, error: null } }), { ...place, google_name: "" });
  assertEquals(out.ok, false);
  if (!out.ok) assertEquals(out.status, 400);
});
