import { assertEquals } from "jsr:@std/assert@1";
import { decodeCursor, encodeCursor, listPlaceViewsLog, type ViewsList } from "./place-views-log.ts";
import { fakeAdmin, type FakeResult } from "../testing/fake-admin.ts";

const PLACE = "22222222-2222-4222-8222-222222222222";
const VIEWER = "33333333-3333-4333-8333-333333333333";
const SECRET_ID = "44444444-4444-4444-8444-444444444444";

const named = (at: string, event_id: number) => ({
  consumer_id: "55555555-5555-4555-8555-555555555555", kind: "viewed", created_at: at, private: false as boolean | undefined,
  first_name: "Ana", avatar_url: "https://example.test/a.jpg", instagram_handle: "ana.mx", instagram_followers_count: 7654,
  plan: "free", anonymous: false, instagram: true, customer: "c".repeat(32), anonymous_id: null, event_id,
});
/** As the SQL answers it: the kind and the day. */
const hidden = (day: string) => ({
  ...named(`${day}T00:00:00+00:00`, 0), private: true, consumer_id: null, first_name: null, avatar_url: null, plan: null, customer: null, event_id: null,
});

// deno-lint-ignore no-explicit-any
type Body = { ok: boolean; events: any[]; next: string | null };

async function list(rows: unknown[], input: { before?: unknown; list?: ViewsList | null; since?: Date; customer?: string } = {}, error?: { code: string; message: string }) {
  const a = fakeAdmin({ table: () => ({ data: null }), rpc: (): FakeResult => error ? { error } : { data: rows } });
  const res = await listPlaceViewsLog(a.client, VIEWER, { placeId: PLACE, before: input.before, customer: input.customer, since: input.since, list: input.list ?? null });
  return { res, body: (await res.json()) as Body, rpcs: a.rpcs };
}

Deno.test("the page cursor round-trips the last row's timestamp, kind and id", () => {
  const next = encodeCursor([named("2026-12-01T10:00:00.123456+00:00", 42)], null);
  assertEquals(decodeCursor(next), { at: "2026-12-01T10:00:00.123456+00:00", kind: "viewed", id: 42 });
});

Deno.test("a bare timestamp still pages by time; anything else is refused", () => {
  assertEquals(decodeCursor("2026-12-01T10:00:00Z"), { at: "2026-12-01T10:00:00Z", kind: null, id: null });
  assertEquals(decodeCursor("not a date"), null);
  assertEquals(decodeCursor("2026-12-01T10:00:00Z|bogus|1"), null);
  assertEquals(decodeCursor("2026-12-01T10:00:00Z|viewed|x"), null);
  assertEquals(decodeCursor(7), null);
  // A private cursor is a day and a count, never a time.
  assertEquals(decodeCursor("2026-12-01T10:00:00Z|private|1"), null);
  assertEquals(decodeCursor("2026-12-01|private|0"), null);
});

Deno.test("a private member's event is 'A private user' and the day, whatever else its row holds", async () => {
  const full = { ...named("2026-12-20T15:03:27+00:00", 991), private: true, consumer_id: SECRET_ID, first_name: "Sofia", instagram_handle: "sofia" };
  const { body } = await list([full, hidden("2026-12-20")], { list: "likes" });
  assertEquals(body.events[0], {
    kind: "viewed",
    at: "2026-12-20T12:00:00.000Z",
    day: "2026-12-20",
    private: true,
    customer: null,
    person: { name: "A private user", avatarUrl: null },
  });
  assertEquals(body.events[1], body.events[0], "two private events of one day are the same event");
});

Deno.test("a row that does not say it is public names nobody", async () => {
  const { body } = await list([{ ...named("2026-12-20T15:03:27+00:00", 1), private: undefined }]);
  assertEquals(body.events[0].person.name, "A private user");
  assertEquals(JSON.stringify(body).includes("15:03"), false);
});

Deno.test("a Public member keeps the name, the key and the exact time", async () => {
  const { body } = await list([named("2026-12-20T15:03:27+00:00", 1)], { list: "views" });
  assertEquals(body.events[0].at, "2026-12-20T15:03:27+00:00");
  assertEquals(body.events[0].customer, "c".repeat(32));
  // The photo, as before; never their Instagram, even if the row held one (MESITA-8233).
  assertEquals(body.events[0].person, { name: "Ana", avatarUrl: "https://example.test/a.jpg" });
  assertEquals(/ana\.mx|7654|instagram/i.test(JSON.stringify(body)), false);
});

Deno.test("the cursor after a private row is its day and how many were read, across pages", async () => {
  const days = (n: number, day: string) => Array.from({ length: n }, () => hidden(day));
  const first = await list([...days(5, "2026-12-21"), ...days(26, "2026-12-20")], { list: "views" });
  assertEquals(first.body.events.length, 30);
  assertEquals(first.body.next, "2026-12-20|private|25");
  const second = await list(days(31, "2026-12-20"), { list: "views", before: first.body.next });
  assertEquals(second.rpcs[0].args, {
    p_place_id: PLACE, p_kind: "viewed", p_limit: 31, p_before: "2026-12-20T00:00:00Z", p_before_private: 25, p_customer: null,
  });
  assertEquals(second.body.next, "2026-12-20|private|55");
});

Deno.test("a private row leaves the period at a midnight, never at its own minute", async () => {
  const rows = [named("2026-12-21T09:00:00+00:00", 2), hidden("2026-12-20")];
  const at = async (since: string) => (await list(rows, { list: "views", since: new Date(since) })).body.events.length;
  assertEquals(await at("2026-12-20T00:00:00Z"), 2);
  assertEquals(await at("2026-12-20T00:00:01Z"), 1);
  assertEquals(await at("2026-12-20T23:59:59Z"), 1);
});

Deno.test("a call that names no list reads opens, never opens and likes together", async () => {
  const { rpcs } = await list([]);
  assertEquals(rpcs[0].args.p_kind, "viewed");
});

Deno.test("before the migration is there the answer is an error, never the old read", async () => {
  const { res, body, rpcs } = await list([], { list: "views" }, { code: "PGRST202", message: "no function" });
  assertEquals(res.status, 500);
  assertEquals(body.ok, false);
  assertEquals(rpcs.map((r: { name: string }) => r.name), ["place_views_page"]);
});
