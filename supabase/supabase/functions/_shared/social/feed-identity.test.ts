// Who the Social feed names, end to end over a fake database (MESITA-7895):
// a signed-out visitor never gets an identity, and a blocked viewer's call
// reads no event.
import { assertEquals } from "jsr:@std/assert@1";
import type { SupabaseClient } from "jsr:@supabase/supabase-js@2";
import type { AuthedUser } from "../core/auth.ts";
import { listActivityFeed } from "./activity-feed.ts";

type Row = Record<string, unknown>;
const uuid = (n: number) => `00000000-0000-4000-8000-${String(n).padStart(12, "0")}`;
const PLACE = uuid(10_000);
const VIEWER = uuid(99_999);
const YEAR = new Date().getUTCFullYear() - 30;

/** 60 events whose rows carry every identity field the SQL can return. */
function fake(standing: Row | null = null) {
  const rows = Array.from({ length: 60 }, (_, i): Row => ({
    consumer_id: uuid(i + 1),
    place_id: PLACE,
    kind: "saved",
    created_at: new Date(Date.now() - (i + 1) * 3_600_000).toISOString(),
    first_name: "Secretname",
    avatar_url: "https://cdn.test/secret-face.jpg",
    instagram_handle: "secret_handle",
    instagram_followers_count: 7_654_321,
    instagram: true,
    plan: "premium",
    birth_year: YEAR,
    sex: "female",
  }));
  const calls: Row[] = [];
  const admin = {
    rpc: (name: string, a: Row) => {
      calls.push({ name, ...a });
      const from = a.p_before ? rows.findIndex((r) => r.consumer_id === a.p_before_consumer) + 1 : 0;
      return Promise.resolve({ data: rows.slice(from, from + (a.p_limit as number)), error: null });
    },
    from: (table: string) => {
      let ids: string[] = [];
      const q: Record<string, unknown> = {
        in: (_c: string, v: string[]) => (ids = v, q),
        maybeSingle: () => Promise.resolve({ data: table === "consumers" ? standing : { discovery_config: {} }, error: null }),
        then: (ok: (v: unknown) => unknown) =>
          Promise.resolve({
            data: table === "places"
              ? ids.map((id) => ({ id, lat: 0, lng: 0 }))
              : table === "consumer_instagram"
              ? ids.map((id) => ({ id }))
              : [],
            error: null,
          }).then(ok),
      };
      for (const m of ["select", "eq", "neq", "not", "is", "or", "filter", "order", "limit"]) q[m] = () => q;
      return q;
    },
  } as unknown as SupabaseClient;
  return { admin, calls, rows };
}

const GUEST = {
  name: "Guest",
  sex: "female",
  age: 30,
  avatarUrl: null,
  handle: null,
  handleLocked: false,
  followers: 0,
  isYou: false,
  plan: "free",
  instagram: false,
  instagramVerified: false,
  anonymous: true,
};

for (const placeId of [null, PLACE]) {
  const feed = placeId ? "a place's feed" : "the ranked feed";

  Deno.test(`Social signed out: ${feed} carries no identity and no exact time, on any page`, async () => {
    const { admin, calls, rows } = fake();
    let before: unknown = null;
    let seen = 0;
    do {
      const res = await listActivityFeed({ admin, user: null, serviceKey: "k" }, { body: {}, before, placeId });
      const text = await res.text();
      for (const secret of ["Secretname", "secret-face", "secret_handle", "7654321", "consumer_id", ...rows.map((r) => String(r.consumer_id))]) {
        assertEquals(text.includes(secret), false, secret);
      }
      const page = JSON.parse(text) as { viewer: string; items: Array<Row & { at: string }>; next: string | null };
      assertEquals(page.viewer, "anonymous");
      for (const item of page.items) {
        assertEquals(Object.keys(item).sort(), ["at", "distanceKm", "kind", "person", "place", "placeId"]);
        assertEquals(item.person, GUEST);
        assertEquals(item.at.slice(10), "T00:00:00.000Z");
      }
      seen += page.items.length;
      before = page.next;
    } while (before);
    assertEquals(seen, 60);
    // Only a place's feed names a place to the SQL, and on every read.
    assertEquals(calls.every((c) => c.p_place_id === (placeId ?? undefined)), true);
  });

  Deno.test(`Social signed in: ${feed} names who the SQL names`, async () => {
    const { admin } = fake({ birth_year: YEAR, social_private: false });
    const user = { id: VIEWER } as AuthedUser;
    const res = await listActivityFeed({ admin, user, serviceKey: "k" }, { body: {}, before: null, placeId });
    const page = await res.json();
    assertEquals(page.viewer, "member");
    const { name, handle, avatarUrl, instagramVerified } = page.items[0].person;
    assertEquals([name, handle, avatarUrl, instagramVerified], ["Secretname", "secret_handle", "https://cdn.test/secret-face.jpg", true]);
  });

  Deno.test(`Social blocked viewer: ${feed} answers before any event is read`, async () => {
    const { admin, calls } = fake({ birth_year: YEAR, social_private: true });
    const user = { id: VIEWER } as AuthedUser;
    const res = await listActivityFeed({ admin, user, serviceKey: "k" }, { body: {}, before: null, placeId });
    assertEquals(await res.json(), { ok: true, viewer: "member", items: [], next: null, blocked: "private" });
    assertEquals(calls, []);
  });
}
