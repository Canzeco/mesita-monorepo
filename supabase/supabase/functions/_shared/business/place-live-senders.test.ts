// MESITA-5892: every place event the Business Console lists reaches the
// place's topic once: a payment settled paid, a guest's answer to a bill, a
// credit link sent or claimed, a reservation created or moved, the cash a
// place received (by the bill's own id); and the bill sweep tells each place
// once per run, never once per ticket.
//
// A real supabase-js client runs against a stub fetch (as in
// place-live.test.ts), so the test sees the requests Realtime would get.

import { assert, assertEquals } from "jsr:@std/assert@1";
import { createClient, type SupabaseClient } from "jsr:@supabase/supabase-js@2";
import { tellPlace, tellPlaces } from "./place-live.ts";
import { settlePaidPayment } from "../bills/settle-payment.ts";
import { placeHears } from "../bills/guest-bill.ts";
import { receivedBillId } from "../bills/tab.ts";
import { claimCredit } from "../wallet/gift-claim.ts";
import { sendCredit } from "../wallet/gift-send.ts";
import { guestTellsSettled, writeReservation } from "../reservations/reservation-doc.ts";
import { runBillsSweep } from "../bills/sweep-cron.ts";
import type { BillRow } from "../bills/pay-bill.ts";
import { type FakeOp, fakeAdmin } from "../testing/fake-admin.ts";

const PLACE = "00000000-0000-4000-8000-00000000a892";
const OTHER = "00000000-0000-4000-8000-00000000b892";
const GUEST = "00000000-0000-4000-8000-00000000c892";
const ROW = "00000000-0000-4000-8000-00000000d892";

type Seen = { url: string; body: unknown };
type Message = { topic: string; event: string; payload: unknown; private: boolean };

/** A client whose PostgREST answers come from `rows` (by table) and `rpcs`
 *  (by function), with the `realtime` flag as given. */
function stubbed(opts: {
  realtime?: boolean;
  rows?: Record<string, unknown>;
  rpcs?: Record<string, unknown>;
}) {
  const seen: Seen[] = [];
  const json = (v: unknown) => new Response(JSON.stringify(v), { status: 200, headers: { "Content-Type": "application/json" } });
  const fetchStub = async (input: string | URL | Request, init?: RequestInit): Promise<Response> => {
    const req = new Request(input, init);
    const text = await req.text();
    seen.push({ url: req.url, body: text ? JSON.parse(text) : null });
    const url = new URL(req.url);
    if (url.pathname.includes("/realtime/v1/api/broadcast")) return new Response(null, { status: 202 });
    const one = (req.headers.get("accept") ?? "").includes("vnd.pgrst.object");
    const rpc = url.pathname.match(/\/rest\/v1\/rpc\/([a-z_]+)/);
    if (rpc) return json(opts.rpcs?.[rpc[1]] ?? { ok: true });
    const table = url.pathname.match(/\/rest\/v1\/([a-z_]+)/)?.[1] ?? "";
    let row: unknown = opts.rows?.[table] ?? {};
    if (table === "app_config") row = { feature_flags: { realtime: opts.realtime ?? true }, money_config: { sending_live: true } };
    return json(one ? row : [row]);
  };
  const admin = createClient("https://stub.supabase.co", "service-key-for-the-test", {
    auth: { persistSession: false, autoRefreshToken: false },
    global: { fetch: fetchStub as typeof fetch },
    realtime: { fetch: fetchStub as typeof fetch },
    // deno-lint-ignore no-explicit-any
  } as any) as SupabaseClient;
  const sent = (): Message[] =>
    seen.filter((s) => s.url.includes("/realtime/")).flatMap((s) => (s.body as { messages: Message[] }).messages);
  const toPlace = () => sent().filter((m) => m.topic.startsWith("place:"));
  const flagReads = () => seen.filter((s) => s.url.includes("/rest/v1/app_config")).length;
  return { admin, seen, sent, toPlace, flagReads };
}

const place = (id: string, payload: unknown) => ({ topic: `place:${id}`, event: "change", payload, private: true });

Deno.test("tellPlaces: each place once, with no id; the flag off reads the flag once and sends nothing", async () => {
  const on = stubbed({});
  assertEquals(await tellPlaces(on.admin, "bill", [PLACE, OTHER, PLACE.toUpperCase(), ""]), 2);
  assertEquals(on.toPlace(), [place(PLACE, { kind: "bill" }), place(OTHER, { kind: "bill" })]);

  const off = stubbed({ realtime: false });
  assertEquals(await tellPlaces(off.admin, "bill", [PLACE, OTHER]), 0);
  assertEquals(off.sent().length, 0);
  assertEquals(off.flagReads(), 1);

  const none = stubbed({});
  assertEquals(await tellPlaces(none.admin, "bill", []), 0);
  assertEquals(none.seen.length, 0);
});

Deno.test("a payment settled paid tells its place once; a replay tells no one", async () => {
  const paid = stubbed({ rows: { wallet_payments: { place_id: PLACE } }, rpcs: { wallet_settle_payment: { ok: true, outcome: "paid" } } });
  assertEquals(await settlePaidPayment(paid.admin, ROW, "pi_1"), "paid");
  assertEquals(paid.toPlace(), [place(PLACE, { kind: "payment", id: ROW })]);

  for (const outcome of ["already_paid", "late_completion"]) {
    const again = stubbed({ rows: { wallet_payments: { place_id: PLACE } }, rpcs: { wallet_settle_payment: { ok: true, outcome } } });
    assertEquals(await settlePaidPayment(again.admin, ROW, "pi_1"), outcome);
    assertEquals(again.sent().length, 0, outcome);
  }
});

Deno.test("a guest's fresh accept, whatever status it leaves, and a fresh decline are heard; a replay or refusal is not", () => {
  for (const status of ["due", "opening", "accepted", "closed"]) {
    assert(placeHears("accept", { ok: true, outcome: "accepted", status }), status);
  }
  assert(placeHears("decline", { ok: true, outcome: "declined" }));
  assert(placeHears("not_mine", { ok: true, outcome: "declined" }));
  assert(!placeHears("accept", { ok: true, outcome: "already" }));
  assert(!placeHears("decline", { ok: true, outcome: "already" }));
  assert(!placeHears("accept", { ok: false, code: "stale" }));
});

Deno.test("cash received tells the bill row's own id; a second tap tells nothing", () => {
  assertEquals(receivedBillId({ ok: true, outcome: "received", tab_id: ROW }), ROW);
  assertEquals(receivedBillId({ ok: true, outcome: "already", tab_id: ROW }), null);
  assertEquals(receivedBillId({ ok: true, outcome: "received", tab_id: "not-an-id" }), null);
  assertEquals(receivedBillId({ ok: false, code: "amount_changed" }), null);
});

Deno.test("a credit link claimed tells its place once; a second tap tells no one", async () => {
  const took = stubbed({ rpcs: { wallet_claim_gift: { ok: true, outcome: "claimed", gift_id: ROW, place_id: PLACE } } });
  const res = await claimCredit(took.admin, { serviceKey: "service-key-for-the-test" }, GUEST, { token: "ABC123", look: false, livemode: false });
  assertEquals(res.status, 200);
  assertEquals(took.toPlace(), [place(PLACE, { kind: "gift", id: ROW })]);

  const again = stubbed({ rpcs: { wallet_claim_gift: { ok: true, outcome: "already_claimed", gift_id: ROW, place_id: PLACE } } });
  await claimCredit(again.admin, { serviceKey: "service-key-for-the-test" }, GUEST, { token: "ABC123", look: false, livemode: false });
  assertEquals(again.sent().length, 0);
});

Deno.test("a credit link sent tells its place once; a replay of the same request tells no one", async () => {
  const placeRow = { id: PLACE, name: "Place", state: "live", currency: "mxn", boost_tier: null };
  const sent = stubbed({ rows: { places: placeRow }, rpcs: { wallet_send_credit: { ok: true, outcome: "sent", gift_id: ROW } } });
  const res = await sendCredit(sent.admin, { serviceKey: "service-key-for-the-test" }, GUEST, { placeId: PLACE, amountCents: 1000, requestId: ROW });
  assertEquals(res.status, 200);
  assertEquals(sent.toPlace(), [place(PLACE, { kind: "gift", id: ROW })]);

  const again = stubbed({ rows: { places: placeRow }, rpcs: { wallet_send_credit: { ok: true, outcome: "already_sent", gift_id: ROW } } });
  await sendCredit(again.admin, { serviceKey: "service-key-for-the-test" }, GUEST, { placeId: PLACE, amountCents: 1000, requestId: ROW });
  assertEquals(again.toPlace().length, 0);
});

Deno.test("a reservation's status change tells its place and its guest, once each", async () => {
  const db = stubbed({ rows: { reservations: { consumer_id: GUEST, place_id: PLACE } }, rpcs: { reservation_write: true } });
  const res = await writeReservation(db.admin, { mode: "update", id: ROW, patch: { state: "confirmed" } });
  assert(res.ok);
  // The nudge runs past the write's answer (tellGuestSoon, MESITA-5890).
  await guestTellsSettled();
  assertEquals(db.toPlace(), [place(PLACE, { kind: "reservation", id: ROW })]);
  assertEquals(db.sent().filter((m) => m.topic === `user:${GUEST}`).length, 1);
});

Deno.test("a guest's new booking tells its place once, with the place it already holds", async () => {
  // consumer-reservation-create books through reservation_insert_capped, not
  // the write door, and tells the place itself (reservation-book.ts).
  const db = stubbed({});
  assertEquals(await tellPlace(db.admin, "reservation", ROW, PLACE), true);
  assertEquals(db.toPlace(), [place(PLACE, { kind: "reservation", id: ROW })]);
  assertEquals(db.seen.filter((s) => s.url.includes("/rest/v1/reservations")).length, 0);
});

Deno.test("a reservation write the place cannot see (a note) tells no one", async () => {
  const db = stubbed({ rows: { reservations: { consumer_id: GUEST, place_id: PLACE } }, rpcs: { reservation_write: true } });
  await writeReservation(db.admin, { mode: "update", id: ROW, patch: { outcome_note: "a note" } });
  await guestTellsSettled();
  assertEquals(db.sent().length, 0);
});

// ── The bill sweep: one message per place per run ─────────────────────────

const NOW = Date.parse("2026-12-05T12:00:00Z");
const at = (s: number) => new Date(NOW - s * 1000).toISOString();

function bill(id: string, placeId: string, over: Partial<BillRow> = {}): BillRow {
  return {
    id, consumer_id: `guest-${id}`, place_id: placeId, livemode: false, currency: "mxn", status: "sent", version: 1,
    bill_cents: 50000, tip_cents: 5000, expires_at: at(-600), created_at: at(0), updated_at: at(400),
    received_version: null, took_cents: null, left_by: null,
    deadline_at: at(5), ended_by: null, not_mine: false,
    quote: null, tender: null, credit_cents: null, cash_cents: null, card_cents: null, held_at: null, charging_at: null,
    paid_at: null, needs_review_at: null, ending_at: null, end_reason: null, ticket: null,
    ...over,
  } as BillRow;
}

const isTimerRead = (op: FakeOp) => op.table === "pay_bills" && "deadline_at:lte" in op.filters;
const isSilentRead = (op: FakeOp) => op.table === "pay_bills" && "deadline_at:gt" in op.filters;

Deno.test("the sweep tells each place once per run, however many of its tickets ended, and never per ticket", async () => {
  const due = [bill("a1", PLACE), bill("a2", PLACE), bill("b1", OTHER)];
  const silent = [bill("a3", PLACE, { deadline_at: at(-300), guest_seen_at: at(400), waiter_seen_at: at(400) } as Partial<BillRow>)];
  const fake = fakeAdmin({
    table: (op) => (isTimerRead(op) ? { data: due } : isSilentRead(op) ? { data: silent } : { data: [] }),
    rpc: (name) => name === "pay_bill_end" ? { data: { ok: true, outcome: "ended", ended_by: "timer", left_by: null } } : { data: { ok: true } },
  });
  const tells: string[][] = [];
  const r = await runBillsSweep({
    admin: fake.client,
    livemode: false,
    now: () => NOW,
    tell: (places) => {
      tells.push([...places].sort());
      return Promise.resolve();
    },
  });
  assertEquals(r.timer.ended, 3);
  assertEquals(tells, [[PLACE, OTHER].sort()]);
  // No ticket read the realtime flag on its own (the one app_config read is
  // the sweep's grace).
  assertEquals(fake.ops.filter((o) => o.table === "app_config" && (o.columns ?? "").includes("feature_flags")).length, 0);
});

Deno.test("a sweep that ends nothing tells no place", async () => {
  const fake = fakeAdmin({ table: () => ({ data: [] }) });
  let called = 0;
  await runBillsSweep({ admin: fake.client, livemode: false, now: () => NOW, tell: () => Promise.resolve(called++) });
  assertEquals(called, 0);
});
