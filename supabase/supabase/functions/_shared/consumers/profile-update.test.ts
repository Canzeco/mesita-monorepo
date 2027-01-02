// MESITA-8233 (Pato, 2027-01-02: "REMOVE INSTAGRAM FOR GUESTS."): a phone build
// from before may still send the Instagram keys with a save. They are ignored:
// nothing of them is written, and no paid Apify read copies a photo.

import { assertEquals } from "jsr:@std/assert@1";
import { updateProfile } from "./profile-update.ts";
import type { UserRequest } from "../core/request.ts";
import type { UpdateProfileBody } from "./update-profile-fields.ts";

const USER_ID = "00000000-0000-4000-8000-000000000001";
type Row = Record<string, unknown>;

/** A guest whose handle is still stored, behind a stand-in supabase-js client. */
function fakeDb() {
  const consumer: Row = { id: USER_ID, code: "1234-5678", deleted_at: null, avatar_url: null, birth_year: 1990, social_private: true };
  const writes: Row[] = [];
  const selects: string[] = [];
  const admin = {
    from(table: string) {
      if (table !== "consumers") throw new Error(`unexpected query on ${table}`);
      const q = {
        select: (columns: string) => (selects.push(columns), q),
        eq: () => q,
        maybeSingle: () => Promise.resolve({ data: { ...consumer }, error: null }),
        single: () => Promise.resolve({ data: { ...consumer }, error: null }),
      };
      return q;
    },
    rpc(name: string, args: Row) {
      if (name !== "consumer_write") throw new Error(`unexpected rpc ${name}`);
      writes.push(args);
      Object.assign(consumer, args.p_consumer);
      return Promise.resolve({ data: 1, error: null });
    },
  };
  const ctx = { env: { url: "https://x.supabase.co" }, user: { id: USER_ID }, admin } as unknown as UserRequest;
  return { ctx, writes, selects };
}

const OLD_KEYS = { use_instagram_photo: true, instagram_handle_shown: true, instagram_followers_emulated: 9000, instagram_handle: "ana.ruiz" };

Deno.test("a save ignores an older build's Instagram keys and starts no Apify read", async () => {
  const realFetch = globalThis.fetch;
  const hadKey = Deno.env.get("APIFY_KEY");
  const fetched: string[] = [];
  globalThis.fetch = ((input: Request | URL | string) => {
    fetched.push(input instanceof Request ? input.url : String(input));
    return Promise.resolve(new Response("[]", { status: 200 }));
  }) as typeof fetch;
  Deno.env.set("APIFY_KEY", "test-key");
  try {
    const { ctx, writes, selects } = fakeDb();
    const res = await updateProfile(ctx, { social_level: "public", ...OLD_KEYS } as UpdateProfileBody);
    const text = await res.text();
    await new Promise((r) => setTimeout(r, 0));
    assertEquals(res.status, 200);
    assertEquals(writes.map((w) => [w.p_consumer, w.p_instagram]), [[{ social_private: false }, {}]]);
    assertEquals(fetched, []);
    assertEquals(/instagram/i.test(text + selects.join()), false);
    // Alone, they are a save of nothing.
    const alone = await updateProfile(ctx, OLD_KEYS as UpdateProfileBody);
    assertEquals([alone.status, writes.length, fetched.length], [400, 1, 0]);
  } finally {
    globalThis.fetch = realFetch;
    if (hadKey === undefined) Deno.env.delete("APIFY_KEY");
    else Deno.env.set("APIFY_KEY", hadKey);
  }
});
