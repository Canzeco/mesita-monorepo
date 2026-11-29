// Pay at the table: the refusals, the RPC errors and the guest's read of a tab
// that live doors still use (MESITA-5239 removed the guest-led tab doors).

import { assertEquals } from "jsr:@std/assert@1";
import { callTabRpc, effectiveStatus, guestTabView, guestRefusal, hashTabToken, rpcRefusal, tableView, type TabPartRow, type TabRow, tabMoney } from "./tab.ts";

const TOKEN = "AbCdEfGhIjKlMnOpQrStUv";
const TAB = "00000000-0000-4000-8000-000000003562";
const REQ = "00000000-0000-4000-8000-0000000a3562";

Deno.test("a short Received answers what is missing", () => {
  const r = rpcRefusal({ ok: false, code: "short", missing_cents: 1000, cash_bill_cents: 10000 });
  assertEquals([r.status, r.code, r.detail?.missing_cents], [409, "short", 1000]);
  assertEquals(rpcRefusal({ ok: false, code: "staff_key" }).status, 403);
});

Deno.test("the token is stored as a 64-character hash", async () => {
  assertEquals((await hashTabToken(TOKEN)).length, 64);
});

function tab(over: Partial<TabRow> = {}): TabRow {
  return {
    id: TAB, place_id: TAB, consumer_id: REQ, status: "paying", currency: "mxn", livemode: false,
    bill_cents: 32000, tip_cents: 4500, ticket: null, bill_version: 2, waiter_name: null, staff_key_hash: "x".repeat(64),
    credit_cents: 22000, cash_bill_cents: 10000, cash_tip_cents: 4500, card_bill_cents: 0, card_tip_cents: 0,
    cash_received_cents: null, billed_at: null, paying_at: null, paid_at: null,
    expires_at: "2026-11-09T10:30:00Z", updated_at: "2026-11-09T10:00:00Z", ...over,
  };
}

function part(over: Partial<TabPartRow> = {}): TabPartRow {
  return {
    id: REQ, part: "outside", status: "open", credit_cents: 22000, outside_cents: 10000, card_cents: 0, tip_cents: 4500,
    paid_at: null, proof_token: null, created_at: "2026-11-09T10:00:00Z", ...over,
  };
}

Deno.test("tabMoney: the cash due is the cash bill part plus the cash tip", () => {
  assertEquals(tabMoney(tab()).cash_due_cents, 14500);
});

Deno.test("a stale tab reads expired, unless a part is in flight or paid", () => {
  const late = Date.parse("2026-11-09T11:00:00Z");
  assertEquals(effectiveStatus(tab({ status: "billed" }), [], late), "expired");
  assertEquals(effectiveStatus(tab(), [part()], late), "paying");
  assertEquals(effectiveStatus(tab(), [part({ status: "paid", paid_at: "2026-11-09T10:10:00Z" })], late), "paid");
  assertEquals(effectiveStatus(tab({ status: "billed" }), [], Date.parse("2026-11-09T10:10:00Z")), "billed");
});

// ── Friends split one bill (MESITA-3695) ────────────────────────────────────

Deno.test("the table: paid, taken and left from its live shares; expired and cancelled shares hold nothing", () => {
  const now = Date.parse("2026-11-09T10:10:00Z");
  const table = tab({ status: "billed", bill_cents: 100000, tip_cents: 10000, split_ways: 3, split_at: "2026-11-09T10:00:00Z" });
  const share = (id: string, over: Partial<TabRow>) =>
    tab({ id, parent_tab_id: TAB, credit_cents: 0, cash_bill_cents: 0, cash_tip_cents: 0, ...over });
  const v = tableView(table, [
    share("s1", { status: "paid", bill_cents: 40000, cash_bill_cents: 40000, cash_tip_cents: 4000, cash_received_cents: 44000 }),
    share("s2", { status: "paying", bill_cents: 30000, card_bill_cents: 30000, expires_at: "2026-11-09T10:05:00Z" }),
    share("s3", { status: "billed", bill_cents: 30000, tip_cents: 3000 }),
    share("s4", { status: "billed", bill_cents: 30000, expires_at: "2026-11-09T10:05:00Z" }),
    share("s5", { status: "cancelled", bill_cents: 30000 }),
  ], now);
  assertEquals([v.paid_cents, v.taken_cents, v.left_cents, v.ways], [40000, 70000, 30000, 3]);
  assertEquals(v.shares.map((s) => [s.id, s.status]), [["s1", "paid"], ["s2", "paying"], ["s3", "billed"]]);
  assertEquals(v.shares[0].cash_due_cents, 44000);
  assertEquals(v.shares[2].tip_cents, 3000);
  assertEquals(v.status, "billed");
});

Deno.test("a split table past its time with nothing moving reads expired; a share in flight keeps it open", () => {
  const late = Date.parse("2026-11-09T11:00:00Z");
  const table = tab({ status: "billed", bill_cents: 100000, split_at: "2026-11-09T10:00:00Z" });
  const paid = tab({ id: "s1", parent_tab_id: TAB, status: "paid", bill_cents: 50000 });
  assertEquals(tableView(table, [paid], late).status, "expired");
  assertEquals(tableView(table, [paid], late).paid_cents, 50000);
  const paying = tab({ id: "s2", parent_tab_id: TAB, status: "paying", bill_cents: 50000 });
  assertEquals(tableView(table, [paid, paying], late).status, "billed");
});

Deno.test("a split guard's raise is a refusal the screens can read, with what is left", async () => {
  const fake = (message: string) => ({ rpc: () => Promise.resolve({ data: null, error: { message } }) }) as unknown as Parameters<typeof callTabRpc>[0];
  assertEquals(await callTabRpc(fake("share_too_big:50000"), "pay_tab_open_parts", {}), { ok: false, code: "share_too_big", left_cents: 50000 });
  assertEquals(await callTabRpc(fake("split_locked"), "pay_tab_open_parts", {}), { ok: false, code: "split_locked" });
  assertEquals(rpcRefusal({ ok: false, code: "share_too_big", left_cents: 50000 }).status, 409);
  let threw = false;
  try {
    await callTabRpc(fake("deadlock detected"), "pay_tab_open_parts", {});
  } catch {
    threw = true;
  }
  assertEquals(threw, true);
});

// ── Guest pays, waiter verifies (MESITA-3707) ──────────────────────────────
// Money: a refused guest tap rolls back in SQL and must reach the guest as its
// refusal (never a 500 or a half-made payment); the typed bill is whole
// centavos and the tip is never paid by credit.

Deno.test("a guest's refused tap reads back as its refusal", async () => {
  const msg = 'guest_refused:{"ok": false, "code": "insufficient", "spendable_cents": 7000}';
  assertEquals(guestRefusal(msg), { ok: false, code: "insufficient", spendable_cents: 7000 });
  assertEquals(guestRefusal("something else"), null);
  const rpc = { rpc: () => Promise.resolve({ data: null, error: { message: msg } }) } as unknown as Parameters<typeof callTabRpc>[0];
  assertEquals((await callTabRpc(rpc, "pay_tab_guest_pay", {})).code, "insufficient");
});

// ━━━ MESITA-3772: guest tabs ━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━

const NOW = Date.parse("2026-11-09T10:10:00Z");

function guestTab(over: Partial<TabRow> = {}): TabRow {
  return tab({ origin: "guest", verified_at: null, credit_cents: 0, cash_bill_cents: 10000, cash_tip_cents: 0, card_bill_cents: 20000, ...over });
}
const cardPart = (over: Partial<TabPartRow> = {}) =>
  part({ id: "card", part: "card", status: "paid", credit_cents: 0, outside_cents: 0, card_cents: 20000, tip_cents: 0, paid_at: "2026-11-09T10:01:00Z", ...over });
const cashPart = (over: Partial<TabPartRow> = {}) =>
  part({ credit_cents: 0, outside_cents: 10000, tip_cents: 0, ...over });

Deno.test("too_many_open names the open payment", () => {
  const r = rpcRefusal({ ok: false, code: "too_many_open", max_open: 1, open_tab_id: TAB, open_place_id: TAB });
  assertEquals([r.status, r.error, r.detail?.open_tab_id], [409, "Get your open payment signed or close it before paying again.", TAB]);
});

// ━━━ MESITA-3776: the guest's ticket number ━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━
// Money: a ticket already paid must reach the guest as its refusal (never a
// second charge by accident); the guest's own repeat is never overridable.

Deno.test("a ticket already paid reads back as its refusal: another guest's, or the guest's own with its id", async () => {
  assertEquals([rpcRefusal({ ok: false, code: "ticket_invalid" }).status, rpcRefusal({ ok: false, code: "ticket_invalid" }).error],
    [400, "That ticket number isn't valid."]);
  const fake = (message: string) => ({ rpc: () => Promise.resolve({ data: null, error: { message } }) }) as unknown as Parameters<typeof callTabRpc>[0];
  const paid = rpcRefusal(await callTabRpc(fake('guest_refused:{"code": "ticket_paid"}'), "pay_tab_guest_pay", {}));
  assertEquals([paid.status, paid.code, paid.error, paid.detail], [409, "ticket_paid", "This ticket already has a payment.", undefined]);
  const mine = rpcRefusal(await callTabRpc(fake(`guest_refused:{"code": "ticket_paid_by_you", "paid_tab_id": "${TAB}"}`), "pay_tab_guest_pay", {}));
  assertEquals([mine.status, mine.code, mine.error, mine.detail?.paid_tab_id], [409, "ticket_paid_by_you", "You already paid this ticket.", TAB]);
});

Deno.test("guest view: each part says what it charged, and the timeline is there (MESITA-3780)", () => {
  const extra = { placeName: null, spendableCents: 0, cashOk: true, nowMs: NOW };
  const v = guestTabView(guestTab({ created_at: "2026-11-09T09:30:00Z", billed_at: "2026-11-09T09:40:00Z" }),
    [cardPart({ tip_cents: 1500 }), cashPart({ id: "cash", part: "outside" })], extra);
  const [card, cash] = v.parts;
  assertEquals([card.card_cents, card.tip_cents], [20000, 1500]);
  assertEquals(cash.cash_cents, 10000);
  assertEquals([v.created_at, v.billed_at], ["2026-11-09T09:30:00Z", "2026-11-09T09:40:00Z"]);
  // The proof token never leaves the server.
  assertEquals(JSON.stringify(v).includes("proof_token"), false);
});
