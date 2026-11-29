// MESITA-3304 (W2a): what the payment and proof doors answer. Money: a proof
// that shows before the money moved, or names who paid, misleads the waiter.
// MESITA-5239: the start-payment tests went with that door.

import { assertEquals } from "jsr:@std/assert@1";
import { type PaymentRow, paymentView, proofView } from "./pay.ts";

const PLACE = "00000000-0000-4000-8000-000000003304";
const TOKEN = "aaaaaaaaaaaaaaaaaaaaa1";

const ROW: PaymentRow = {
  id: "p1", place_id: PLACE, status: "paid", amount_cents: 5000, credit_cents: 5000, card_cents: 0, tip_cents: 0,
  currency: "mxn", paid_at: "2026-11-07T12:00:00Z", proof_token: TOKEN, proof_seen_at: null, ticket: "T-12", refunded_cents: 0, livemode: false,
  stripe_checkout_session_id: null, stripe_account_id: null, created_at: "2026-11-07T11:59:00Z", expires_at: null,
};

Deno.test("paymentView (MESITA-3305): an open card part has no proof yet, a paid one does", () => {
  const open = paymentView({ ...ROW, status: "open", paid_at: null, card_cents: 500, amount_cents: 5500 }, "Casa");
  assertEquals(open.proof, null);
  assertEquals(open.status, "open");
  assertEquals(open.card_cents, 500);
  assertEquals(paymentView(ROW, "Casa").proof?.token, TOKEN);
});

Deno.test("proofView: what the staff page reads, and nothing about who paid", () => {
  const v = proofView(ROW, "Casa", "2026-11-07T12:01:00Z");
  assertEquals(Object.keys(v).sort(), ["amount_cents", "currency", "paid_at", "place", "seen_at", "server_time", "status", "test_mode", "ticket"]);
  assertEquals(v.place, { name: "Casa" });
  assertEquals(v.test_mode, true);
  assertEquals(v.server_time, "2026-11-07T12:01:00Z");
});

Deno.test("paymentView: a refunded payment keeps its status; no token, no proof", () => {
  assertEquals(paymentView({ ...ROW, status: "refunded" }, "Casa").status, "refunded");
  assertEquals(paymentView({ ...ROW, status: "partly_refunded", refunded_cents: 1200 }, "Casa").refunded_cents, 1200);
  assertEquals(paymentView({ ...ROW, proof_token: null }, "Casa").proof, null);
  assertEquals(paymentView(ROW, null).place, { id: PLACE, name: null });
});
