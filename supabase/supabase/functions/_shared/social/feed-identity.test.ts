// Who the Social feed names, end to end over a fake database (MESITA-7895):
// a signed-out visitor never gets an identity, a blocked viewer's call reads
// no event, and a private like (MESITA-8173) tells nobody whose it is.
import { assertEquals } from "jsr:@std/assert@1";
import type { SupabaseClient } from "jsr:@supabase/supabase-js@2";
import type { AuthedUser } from "../core/auth.ts";
import { listActivityFeed } from "./activity-feed.ts";

type Row = Record<string, unknown>;
const uuid = (n: number) => `00000000-0000-4000-8000-${String(n).padStart(12, "0")}`;
const PLACE = uuid(10_000);
const VIEWER = uuid(99_999);
const YEAR = new Date().getUTCFullYear() - 30;

/** 60 events whose rows carry every identity field the SQL can return;
 *  `change` rewrites one. `blocked` are the members in a block with the viewer. */
function fake(standing: Row | null = null, change: (row: Row, i: number) => Row = (row) => row, blocked: string[] = []) {
  const rows = Array.from({ length: 60 }, (_, i): Row => change({
    consumer_id: uuid(i + 1),
    cursor_id: uuid(i + 1),
    place_id: PLACE,
    kind: "saved",
    private: false,
    created_at: new Date(Date.now() - (i + 1) * 3_600_000).toISOString(),
    cursor_at: new Date(Date.now() - (i + 1) * 3_600_000).toISOString(),
    first_name: "Secretname",
    avatar_url: "https://cdn.test/secret-face.jpg",
    instagram_handle: "secret_handle",
    instagram_followers_count: 7_654_321,
    instagram: true,
    plan: "premium",
    birth_year: YEAR,
    sex: "female",
  }, i));
  const calls: Row[] = [];
  const admin = {
    rpc: (name: string, a: Row) => {
      calls.push({ name, ...a });
      const from = a.p_before ? rows.findIndex((r) => r.cursor_id === a.p_before_id) + 1 : 0;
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
              : table === "social_blocks"
              ? blocked.map((id) => ({ consumer_id: VIEWER, blocked_id: id }))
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

/** What every caller gets of a private like: nothing but the place and the day. */
const PRIVATE = {
  name: "A private user",
  sex: null,
  age: null,
  avatarUrl: null,
  handle: null,
  handleLocked: false,
  followers: 0,
  isYou: false,
  plan: "free",
  instagram: false,
  instagramVerified: false,
  anonymous: true,
  private: true,
};
const DAY = new Date(Date.now() - 3 * 86_400_000).toISOString().slice(0, 10);
/** Every row is one member's like the same day, at a new place each hour. Its
 *  identity fields stay full, as if the SQL had leaked them. */
const allPrivate = (oneConsumer: string) => (row: Row, i: number): Row => ({
  ...row,
  consumer_id: oneConsumer,
  private: true,
  place_id: i < 20 ? uuid(20_000 + ((i * 7) % 20)) : PLACE,
  created_at: `${DAY}T00:00:00+00:00`,
  cursor_at: `${DAY}T${String(23 - (i % 20)).padStart(2, "0")}:41:07.123456+00:00`,
});

for (const placeId of [null, PLACE]) {
  const feed = placeId ? "a place's feed" : "the ranked feed";
  for (const signedIn of [true, false]) {
    Deno.test(`Social private like: ${feed}, signed ${signedIn ? "in" : "out"}: no identity, no hour, nothing in common, even if the SQL leaked it`, async () => {
      // The viewer is the liker: not even they are told it is theirs.
      const { admin, rows } = fake({ birth_year: YEAR, social_private: false }, allPrivate(VIEWER));
      const user = signedIn ? { id: VIEWER } as AuthedUser : null;
      let before: unknown = null;
      let seen = 0;
      do {
        const res = await listActivityFeed({ admin, user, serviceKey: "k" }, { body: {}, before, placeId });
        const text = await res.text();
        for (const secret of ["Secretname", "secret-face", "secret_handle", "7654321", "cursor_", ":41:07", VIEWER, ...rows.map((r) => String(r.cursor_id))]) {
          assertEquals(text.includes(secret), false, secret);
        }
        const page = JSON.parse(text) as { items: Array<Row & { at: string }>; next: string | null };
        for (const item of page.items) {
          assertEquals(Object.keys(item).sort(), ["at", "distanceKm", "kind", "person", "place", "placeId"]);
          assertEquals(item.person, PRIVATE);
          assertEquals(item.at, `${DAY}T00:00:00.000Z`);
        }
        seen += page.items.length;
        before = page.next;
      } while (before);
      assertEquals(seen, 60);
    });
  }
}

Deno.test("Social private like: the ranked feed orders one day's by the place, never by the hour", async () => {
  const { admin } = fake(null, allPrivate(VIEWER));
  const res = await listActivityFeed({ admin, user: null, serviceKey: "k" }, { body: {}, before: null, placeId: null });
  const ids = (await res.json()).items.map((x: { placeId: string }) => x.placeId);
  assertEquals(ids, [...ids].sort());
});

Deno.test("Social private like: a view marked private never leaves", async () => {
  const { admin } = fake(null, (row, i) => ({ ...allPrivate(VIEWER)(row, i), kind: "viewed" }));
  for (const placeId of [null, PLACE]) {
    const res = await listActivityFeed({ admin, user: null, serviceKey: "k" }, { body: {}, before: null, placeId });
    assertEquals((await res.json()).items, []);
  }
});

Deno.test("Social private like: a block hides a member's public rows and never a private one", async () => {
  // The SQL sends no member with a private like, so nothing can match it.
  const { admin, rows } = fake(
    { birth_year: YEAR, social_private: false },
    (row, i) => i % 2 ? row : { ...row, consumer_id: null, private: true, created_at: `${DAY}T00:00:00+00:00` },
    Array.from({ length: 60 }, (_, i) => uuid(i + 1)),
  );
  const user = { id: VIEWER } as AuthedUser;
  const res = await listActivityFeed({ admin, user, serviceKey: "k" }, { body: {}, before: null, placeId: PLACE });
  const items = (await res.json()).items as Array<{ person: unknown }>;
  assertEquals(items.length, 20);
  assertEquals(items.every((x) => (x.person as Row).private === true), true);
  assertEquals(rows.filter((r) => r.private).length, 30);
});

/** The ranked feed over `events` as the SQL would answer them: each day's
 *  private likes after its public events. */
function sqlOrder(events: Array<{ at: number; private: boolean; place: string }>): SupabaseClient {
  const day = (t: number) => Math.floor(t / 86_400_000) * 86_400_000;
  const rows = events.map((e, i): Row => ({
    consumer_id: e.private ? null : uuid(i + 1),
    cursor_id: uuid(i + 1),
    place_id: e.place,
    kind: e.private ? "saved" : "viewed",
    private: e.private,
    created_at: new Date(e.private ? day(e.at) : e.at).toISOString(),
    cursor_at: new Date(e.at).toISOString(),
  })).sort((a, b) =>
    String(b.created_at).localeCompare(String(a.created_at)) || Number(a.private) - Number(b.private) ||
    String(b.cursor_at).localeCompare(String(a.cursor_at))
  );
  const { admin } = fake();
  return {
    from: (table: string) => admin.from(table),
    rpc: (_: string, a: Row) => {
      const from = a.p_before ? rows.findIndex((r) => r.cursor_id === a.p_before_id) + 1 : 0;
      return Promise.resolve({ data: rows.slice(from, from + (a.p_limit as number)), error: null });
    },
  } as unknown as SupabaseClient;
}
/** The whole ranked feed: how many public rows, and the places of the private ones. */
async function readRanked(admin: SupabaseClient) {
  let before: unknown = null;
  let shown = 0;
  const likes: string[] = [];
  do {
    const res = await listActivityFeed({ admin, user: null, serviceKey: "k" }, { body: {}, before, placeId: null });
    const page = await res.json() as { items: Row[]; next: string | null };
    for (const x of page.items) (x.person as Row).private ? likes.push(String(x.placeId)) : shown++;
    before = page.next;
  } while (before);
  return { shown, likes: likes.sort() };
}

Deno.test("Social private like: a day's private likes leave the ranked feed's pool together, whatever their hours", async () => {
  const start = Date.parse(`${DAY}T00:00:00Z`);
  // `newer` public events after the day, 20 on it, and three private likes on it.
  const read = (newer: number, hours: number[]) =>
    readRanked(sqlOrder([
      ...Array.from({ length: newer }, (_, i) => ({ at: start + 86_400_000 + i * 60_000, private: false, place: PLACE })),
      ...Array.from({ length: 20 }, (_, i) => ({ at: start + (i + 1) * 3_600_000, private: false, place: PLACE })),
      ...hours.map((h, i) => ({ at: start + h * 3_600_000 + 1, private: true, place: uuid(30_000 + i) })),
      ...Array.from({ length: 100 }, (_, i) => ({ at: start - (i + 1) * 60_000, private: false, place: PLACE })),
    ]));
  const seen = new Set<number>();
  for (const newer of [470, 476, 477, 478, 479, 480, 490]) {
    const early = await read(newer, [1, 2, 3]);
    assertEquals(early, await read(newer, [21, 9, 15]), `${newer} newer events: the hours change nothing`);
    seen.add(early.likes.length);
  }
  assertEquals([...seen].sort(), [0, 3], "all of the day's, or none");
});

Deno.test("Social private like: one whose day was not over at the first page waits for the next refresh", async () => {
  const today = Math.floor(Date.now() / 86_400_000) * 86_400_000;
  const { likes } = await readRanked(sqlOrder([
    { at: today, private: true, place: uuid(30_000) },
    { at: today - 1, private: true, place: uuid(30_001) },
  ]));
  assertEquals(likes, [uuid(30_001)]);
});
