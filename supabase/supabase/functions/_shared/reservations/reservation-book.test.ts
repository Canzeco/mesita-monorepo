// The booking's insert (MESITA-5890): a reservation made through the locked
// SQL insert (reservation_insert_capped) tells the guest's Bookings live, as
// every write through writeReservation does (MESITA-5800); a replayed request
// made nothing new and tells no one.
//
// A real supabase-js client runs against a stub fetch, so the test sees the
// requests PostgREST and Realtime would get.

import { assert, assertEquals } from "jsr:@std/assert@1";
import { createClient, type SupabaseClient } from "jsr:@supabase/supabase-js@2";
import { insertCapped } from "./reservation-book.ts";
import { type CappedInsertArgs } from "./reservation-book-capped.ts";
import { guestTellsSettled } from "./reservation-doc.ts";

const GUEST = "00000000-0000-4000-8000-00000000c589";
const TICKET = "00000000-0000-4000-8000-00000000d589";

type Seen = { url: string; body: unknown };

function stubbed(answers: unknown[], opts: { readFails?: boolean } = {}) {
  const seen: Seen[] = [];
  const queue = [...answers];
  const json = (v: unknown, status = 200) =>
    new Response(JSON.stringify(v), { status, headers: { "Content-Type": "application/json" } });
  const fetchStub = async (input: string | URL | Request, init?: RequestInit): Promise<Response> => {
    const req = new Request(input, init);
    const text = await req.text();
    seen.push({ url: req.url, body: text ? JSON.parse(text) : null });
    if (req.url.includes("/rest/v1/rpc/reservation_insert_capped")) return json(queue.shift() ?? null);
    if (req.url.includes("/rest/v1/app_config")) return json({ feature_flags: { realtime: true } });
    if (req.url.includes("/rest/v1/reservations")) {
      if (opts.readFails) return json({ message: "read timed out", code: "57014" }, 500);
      return json({ id: TICKET, consumer_id: GUEST, state: "pending", project_id: "p1" });
    }
    if (req.url.includes("/realtime/v1/api/broadcast")) return new Response(null, { status: 202 });
    return new Response("unexpected", { status: 500 });
  };
  const admin = createClient("https://stub.supabase.co", "service-key-for-the-test", {
    auth: { persistSession: false, autoRefreshToken: false },
    global: { fetch: fetchStub as typeof fetch },
    realtime: { fetch: fetchStub as typeof fetch },
    // deno-lint-ignore no-explicit-any
  } as any) as SupabaseClient;
  const broadcasts = () => seen.filter((s) => s.url.includes("/realtime/"));
  return { admin, seen, broadcasts };
}

const ARGS: CappedInsertArgs = {
  p_consumer_id: GUEST,
  p_place_id: "00000000-0000-4000-8000-00000000e589",
  p_reserved_at: "2026-12-10T02:00:00.000Z",
  p_party_size: 2,
  p_notes: null,
  p_consumer_notify: "app",
  p_confirm_notify: "app",
  p_guest_first_name: "Ada",
  p_guest_last_name: "Lovelace",
  p_request_id: null,
  p_time_window_minutes: 30,
  p_seating: "any",
  p_month_start: "2026-12-01T06:00:00.000Z",
  p_cap: null,
  p_live_since: "2026-12-05T00:00:00.000Z",
  p_is_test: false,
  p_consumer_phone: null,
};

function messages(body: unknown): Array<{ topic: string; payload: unknown }> {
  return ((body as { messages?: unknown[] })?.messages ?? []) as Array<{ topic: string; payload: unknown }>;
}

Deno.test("a booking made through reservation_insert_capped tells the guest's own topic once", async () => {
  const { admin, broadcasts } = stubbed([{ ok: true, id: TICKET }]);
  const res = await insertCapped(admin, ARGS);
  assertEquals(res.kind, "created");
  await guestTellsSettled();
  const sent = broadcasts();
  assertEquals(sent.length, 1);
  const [m] = messages(sent[0].body);
  assertEquals(m.topic, `user:${GUEST}`);
  assertEquals(m.payload, { kind: "reservation", id: TICKET });
});

Deno.test("a reference code drawn twice redraws, and the booking still tells the guest once", async () => {
  const { admin, broadcasts, seen } = stubbed([
    { ok: false, code: "reference_taken" },
    { ok: true, id: TICKET },
  ]);
  const res = await insertCapped(admin, ARGS);
  assertEquals(res.kind, "created");
  await guestTellsSettled();
  assertEquals(seen.filter((s) => s.url.includes("reservation_insert_capped")).length, 2);
  assertEquals(broadcasts().length, 1);
});

Deno.test("a replayed request, a live ticket or a full month tells no one", async () => {
  for (
    const answer of [
      { ok: true, replay: true, id: TICKET },
      { ok: false, code: "already_reserved", reservation_id: TICKET },
      { ok: false, code: "reservation_limit_reached", limit: 4 },
    ]
  ) {
    const { admin, broadcasts } = stubbed([answer]);
    const res = await insertCapped(admin, ARGS);
    assert(res.kind !== "created", JSON.stringify(answer));
    await guestTellsSettled();
    assertEquals(broadcasts().length, 0, JSON.stringify(answer));
  }
});

Deno.test("a ticket made but not read back is still a create (MESITA-6618)", async () => {
  const { admin, broadcasts } = stubbed([{ ok: true, id: TICKET }], { readFails: true });
  const res = await insertCapped(admin, ARGS);
  assertEquals(res.kind, "created_unread");
  assertEquals(res.kind === "created_unread" ? res.reservationId : null, TICKET);
  await guestTellsSettled();
  assertEquals(broadcasts().length, 1);
});

Deno.test("a replay whose read-back fails made nothing new", async () => {
  const { admin, broadcasts } = stubbed([{ ok: true, replay: true, id: TICKET }], { readFails: true });
  const res = await insertCapped(admin, ARGS);
  assertEquals(res.kind, "error");
  await guestTellsSettled();
  assertEquals(broadcasts().length, 0);
});

Deno.test("the booking hands test mode to reservation_insert_capped as p_is_test (MESITA-5921)", async () => {
  for (const isTest of [true, false]) {
    const { admin, seen } = stubbed([{ ok: true, id: TICKET }]);
    const res = await insertCapped(admin, { ...ARGS, p_is_test: isTest });
    assertEquals(res.kind, "created");
    await guestTellsSettled();
    const rpc = seen.find((s) => s.url.includes("reservation_insert_capped"));
    assertEquals((rpc?.body as { p_is_test?: unknown })?.p_is_test, isTest);
  }
});
