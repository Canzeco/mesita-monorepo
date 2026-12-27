// Pay at the table: the refusals, the RPC errors and the guest's read of a tab
// that live doors still use (MESITA-5239 removed the guest-led tab doors).

import { assertEquals } from "jsr:@std/assert@1";
import { callTabRpc, guestTabView, hashTabToken, paymentRef, rpcRefusal, type TabPartRow, type TabRow, tabMoney } from "./tab.ts";

const TOKEN = "AbCdEfGhIjKlMnOpQrStUv";
const TAB = "00000000-0000-4000-8000-000000003562";
const REQ = "00000000-0000-4000-8000-0000000a3562";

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

Deno.test("a refusal code with no sentence of its own answers the default", () => {
  for (const code of ["ended", "amount_changed", "waiting" + "_bill", "billed", "paying", "not" + "_paid"]) {
    const r = rpcRefusal({ ok: false, code });
    assertEquals([r.status, r.code, r.error], [409, code, "That did not go through"]);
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

// ━━━ MESITA-3772: guest tabs ━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━


function guestTab(over: Partial<TabRow> = {}): TabRow {
  return tab({ verified_at: null, credit_cents: 0, cash_bill_cents: 10000, cash_tip_cents: 0, card_bill_cents: 20000, ...over });
}
const cardPart = (over: Partial<TabPartRow> = {}) =>
  part({ id: "card", part: "card", status: "paid", credit_cents: 0, outside_cents: 0, card_cents: 20000, tip_cents: 0, paid_at: "2026-11-09T10:01:00Z", ...over });
const cashPart = (over: Partial<TabPartRow> = {}) =>
  part({ credit_cents: 0, outside_cents: 10000, tip_cents: 0, ...over });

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

Deno.test("MESITA-8051: only a paid card part has a Stripe reference", () => {
  const pi = "pi_1";
  assertEquals(paymentRef({ part: "card", paid_at: "2026-12-26T00:00:00Z", stripe_payment_intent_id: pi }), pi);
  // A card that was tried and did not pay is not a payment to ask an invoice for.
  assertEquals(paymentRef({ part: "card", paid_at: null, stripe_payment_intent_id: pi }), null);
  assertEquals(paymentRef({ part: "outside", paid_at: "2026-12-26T00:00:00Z", stripe_payment_intent_id: pi }), null);
  assertEquals(paymentRef({ part: "credit", paid_at: "2026-12-26T00:00:00Z", stripe_payment_intent_id: null }), null);
  // A payment row without `part` (the receipt's read) goes by its card money.
  assertEquals(paymentRef({ card_cents: 500, paid_at: "2026-12-26T00:00:00Z", stripe_payment_intent_id: pi }), pi);
  assertEquals(paymentRef({ card_cents: 0, paid_at: "2026-12-26T00:00:00Z", stripe_payment_intent_id: pi }), null);
});
