// Pay at the table: the refusals, the RPC errors and the guest's read of a tab
// that live doors still use (MESITA-5239 removed the guest-led tab doors).

import { assertEquals } from "jsr:@std/assert@1";
import { callTabRpc, guestTabView, guestRefusal, hashTabToken, rpcRefusal, type TabPartRow, type TabRow, tabMoney } from "./tab.ts";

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
    id: TAB, place_id: TAB, consumer_id: REQ, status: "accepted", currency: "mxn", livemode: false,
    bill_cents: 32000, tip_cents: 4500, ticket: null, bill_version: 2, staff_key_hash: "x".repeat(64),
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

// MESITA-5810: the refusals once named after the older tab words keep their
// sentence and HTTP status under their new names; the old names are no
// refusal of their own.
Deno.test("a refusal renamed from a tab word answers the same sentence and status", () => {
  const same: Array<[string, number, string]> = [
    ["not_billed", 409, "The waiter has not sent the bill yet"],
    ["bill_sent", 409, "The waiter already sent the bill"],
    ["guest_paying", 409, "The guest is already paying this tab"],
    ["unpaid", 409, "This payment is not paid yet"],
  ];
  for (const [code, status, error] of same) {
    const r = rpcRefusal({ ok: false, code });
    assertEquals([r.status, r.code, r.error], [status, code, error]);
  }
  for (const old of ["waiting" + "_bill", "billed", "paying", "not" + "_paid"]) {
    assertEquals(rpcRefusal({ ok: false, code: old }).error, "That did not go through");
  }
});

Deno.test("an RPC error that is no refusal throws", async () => {
  const fake = { rpc: () => Promise.resolve({ data: null, error: { message: "deadlock detected" } }) } as unknown as Parameters<typeof callTabRpc>[0];
  let threw = false;
  try {
    await callTabRpc(fake, "pay_bill_accept", {});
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
  assertEquals((await callTabRpc(rpc, "pay_bill_accept", {})).code, "insufficient");
});

// ━━━ MESITA-3772: guest tabs ━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━


function guestTab(over: Partial<TabRow> = {}): TabRow {
  return tab({ verified_at: null, credit_cents: 0, cash_bill_cents: 10000, cash_tip_cents: 0, card_bill_cents: 20000, ...over });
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
  const paid = rpcRefusal(await callTabRpc(fake('guest_refused:{"code": "ticket_paid"}'), "pay_bill_accept", {}));
  assertEquals([paid.status, paid.code, paid.error, paid.detail], [409, "ticket_paid", "This ticket already has a payment.", undefined]);
  const mine = rpcRefusal(await callTabRpc(fake(`guest_refused:{"code": "ticket_paid_by_you", "paid_tab_id": "${TAB}"}`), "pay_bill_accept", {}));
  assertEquals([mine.status, mine.code, mine.error, mine.detail?.paid_tab_id], [409, "ticket_paid_by_you", "You already paid this ticket.", TAB]);
});

Deno.test("guest view: each part says what it charged, and the timeline is there (MESITA-3780)", () => {
  const extra = { placeName: null, spendableCents: 0, cashOk: true, ticket: { ticket_status: "in_progress" as const, cancel_reason: null }, state: "accepted" as const };
  const v = guestTabView(guestTab({ created_at: "2026-11-09T09:30:00Z", billed_at: "2026-11-09T09:40:00Z" }),
    [cardPart({ tip_cents: 1500 }), cashPart({ id: "cash", part: "outside" })], extra);
  const [card, cash] = v.parts;
  assertEquals([card.card_cents, card.tip_cents], [20000, 1500]);
  assertEquals(cash.cash_cents, 10000);
  assertEquals([v.created_at, v.billed_at], ["2026-11-09T09:30:00Z", "2026-11-09T09:40:00Z"]);
  // The proof token never leaves the server.
  assertEquals(JSON.stringify(v).includes("proof_token"), false);
});

Deno.test("MESITA-5810: the guest's tab carries the catalog status, cancel reason and handshake step, no older tab word", () => {
  const extra = { placeName: null, spendableCents: 0, cashOk: true };
  const live = guestTabView(tab(), [], { ...extra, ticket: { ticket_status: "in_progress", cancel_reason: null }, state: "accepted" });
  assertEquals([live.state, live.ticket_status, live.cancel_reason], ["accepted", "in_progress", null]);
  assertEquals("status" in live, false);
  const ended = guestTabView(tab({ status: "cancelled" }), [], { ...extra, ticket: { ticket_status: "cancelled", cancel_reason: "waiter_cancelled" }, state: "cancelled" });
  assertEquals([ended.state, ended.ticket_status, ended.cancel_reason], ["cancelled", "cancelled", "waiter_cancelled"]);
});
