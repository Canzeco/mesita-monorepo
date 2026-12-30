// The ranked Social feed, page by page (MESITA-7448), over a fake database.
import { assertEquals } from "jsr:@std/assert@1";
import type { SupabaseClient } from "jsr:@supabase/supabase-js@2";
import { listActivityFeed } from "./activity-feed.ts";

type Row = Record<string, unknown>;
const NOW = Date.now();
const uuid = (n: number) => `00000000-0000-4000-8000-${String(n).padStart(12, "0")}`;

/** `count` events, newest first, one an hour; place `i` sits `km(i)` east. */
function fake(count: number, config: { social: Row }, km: (i: number) => number) {
  const rows = Array.from({ length: count }, (_, i): Row => ({
    consumer_id: uuid(i),
    cursor_id: uuid(i),
    place_id: uuid(10_000 + i),
    kind: "viewed",
    private: false,
    created_at: new Date(NOW - (i + 1) * 3_600_000).toISOString(),
    cursor_at: new Date(NOW - (i + 1) * 3_600_000).toISOString(),
    instagram_followers_count: 7_654_321,
  }));
  const admin = {
    rpc: (_name: string, a: Row) => {
      const from = a.p_before ? rows.findIndex((r) => r.cursor_id === a.p_before_id) + 1 : 0;
      return Promise.resolve({ data: rows.slice(from, from + (a.p_limit as number)), error: null });
    },
    from: (table: string) => {
      let ids: string[] = [];
      const q: Record<string, unknown> = {
        in: (_c: string, v: string[]) => (ids = v, q),
        maybeSingle: () => Promise.resolve({ data: { discovery_config: config }, error: null }),
        then: (ok: (v: unknown) => unknown) => {
          const data = table === "places"
            ? ids.map((id) => ({ id, lat: 0, lng: km(Number(id.slice(-12)) - 10_000) / 111.195 }))
            : [];
          return Promise.resolve({ data, error: null }).then(ok);
        },
      };
      for (const m of ["select", "eq", "neq", "not", "is", "or", "filter", "order", "limit"]) q[m] = () => q;
      return q;
    },
  } as unknown as SupabaseClient;
  return async (body: Row, before: unknown = null) => {
    const res = await listActivityFeed({ admin, user: null, serviceKey: "k" }, { body, before, placeId: null });
    const text = await res.text();
    assertEquals(text.includes("7654321"), false, "no follower count leaves");
    const j = JSON.parse(text) as { items: Array<{ placeId: string; distanceKm: number | null }>; next: string | null };
    return { ids: j.items.map((x) => Number(x.placeId.slice(-12)) - 10_000), items: j.items, next: j.next };
  };
}

Deno.test("Social: pages follow on with no repeat or gap, even when Batch Size changes between them", async () => {
  const config = { social: { batch: 5 } as Row };
  const read = fake(12, config, () => 1);
  const one = await read({});
  assertEquals(one.ids, [0, 1, 2, 3, 4]);
  config.social = { batch: 4 };
  const two = await read({}, one.next);
  assertEquals(two.ids, [5, 6, 7, 8]);
  const three = await read({}, two.next);
  assertEquals(three.ids, [9, 10, 11]);
  assertEquals(three.next, null);
});

Deno.test("Social: the feed ends after the newest 500 events", async () => {
  const read = fake(620, { social: { batch: 200 } }, () => 1);
  const seen: number[] = [];
  let next: string | null = null;
  do {
    const page = await read({}, next);
    seen.push(...page.ids);
    next = page.next;
  } while (next);
  assertEquals(seen.length, 500);
  assertEquals(new Set(seen).size, 500);
});

Deno.test("Social: a near event passes a newer far one at a point; a city ranks without distance and cuts by its circle", async () => {
  const read = fake(3, { social: {} }, (i) => [40, 1, 90][i]);
  assertEquals((await read({ lat: 0, lng: 0 })).ids[0], 1);
  const city = await read({ lat: 0, lng: 0, radiusKm: 50 });
  assertEquals(city.ids, [0, 1]);
  assertEquals(city.items.map((x) => x.distanceKm), [null, null]);
});
