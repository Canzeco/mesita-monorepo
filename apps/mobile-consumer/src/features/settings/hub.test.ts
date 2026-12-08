import { paymentTickets, refundsFrom, visitStatus, visitsWithPayments, voucherLines } from "./hub";
import { visitNote } from "./visit";

// MESITA-6292: one meal, one ticket, one refund per purchase (the web's walletRows).
test("a payment that paid a visit is not a second row, and a refund is one row per purchase", () => {
  const at = "2026-11-30T12:00:00.000Z";
  const balance = {
    place_id: "p1",
    place: { id: "p1", name: "Casa" },
    currency: "mxn",
    entries: [
      { id: "e1", kind: "spend", amount_cents: -2000, at, pending: false, payment_id: "pay1" },
      { id: "e2", kind: "spend", amount_cents: -3000, at, pending: false, payment_id: "pay2" },
      { id: "e3", kind: "reversal", amount_cents: -4000, at, pending: false, purchase_id: "u1", refunded_cents: 3500 },
      { id: "e4", kind: "reversal", amount_cents: -1000, at, pending: false, purchase_id: "u1" },
      { id: "e5", kind: "refund", amount_cents: 500, at, pending: false, payment_id: "pay2" },
    ],
  } as unknown as Parameters<typeof paymentTickets>[0]["balances"][number];
  const payments = paymentTickets({ balances: [balance] });
  const visit = { ...payments[0], id: "tab1", kind: "visit" as const, paymentId: null, paymentIds: ["pay1"] };
  expect(visitsWithPayments([visit], payments, null).map((r) => r.id)).toEqual(["tab1", "p-pay2"]);
  const refunds = refundsFrom({ balances: [balance] });
  expect(refunds).toHaveLength(1);
  expect(refunds[0].amount).toContain("35");
});

const at = "2026-11-30T12:00:00.000Z";
const place = { place_id: "p1", place: { name: "Casa" }, currency: "mxn" };

test("a bonus folds into its voucher and a refunded voucher reads Refunded, in the catalog's words", () => {
  const lines = voucherLines([
    {
      ...place,
      entries: [
        { kind: "voucher", amount_cents: 10000, at, pending: false, purchase_id: "u1" },
        { kind: "bonus", amount_cents: 3000, at, pending: true, purchase_id: "u1" },
        { kind: "voucher", amount_cents: 5000, at: "2026-11-29T12:00:00.000Z", pending: false, purchase_id: "u2" },
        { kind: "reversal", amount_cents: -5000, at, pending: false, purchase_id: "u2", payment_id: null },
      ],
    },
  ]);
  expect(lines.map((l) => [l.entryKey.split(".")[0], l.state.label])).toEqual([
    ["voucher", "Paid, bonus pending"],
    ["voucher", "Refunded"],
  ]);
});

// MESITA-5804: a visit's state is its catalog status alone; the older tab
// word (`status`) is never read, so a read without it renders the same.
test("a visit reads its catalog status, never the older tab word", () => {
  const rows = [
    { ticket_status: "in_progress", state: "accepted" },
    { ticket_status: "completed", state: "paid" },
    { ticket_status: "cancelled", state: "cancelled" },
  ];
  const seen = rows.map((r) => [visitStatus(r).key, visitStatus({ ...r, status: "paying" } as typeof r).key]);
  expect(seen).toEqual([
    ["in_progress", "in_progress"],
    ["completed", "completed"],
    ["cancelled", "cancelled"],
  ]);
  // No ticket_status: the handshake step decides; nothing at all is never blank.
  expect(visitStatus({ state: "sent" }).key).toBe("in_progress");
  expect(visitStatus({}).label).not.toBe("");
});

test("a visit's note reads the handshake step, and a read without it does not crash", () => {
  const facts = { guestTyped: true, verified: true };
  expect(visitNote("in_progress", { ...facts, state: "open" }, "en")).toBe("Waiting for the bill.");
  expect(visitNote("in_progress", { ...facts, state: "sent" }, "en")).toBe("Not paid yet.");
  expect(visitNote("in_progress", { ...facts, state: "accepted" }, "en")).toBeNull();
  expect(visitNote("in_progress", facts, "en")).toBeNull();
  expect(visitNote("completed", { guestTyped: true, verified: false }, "en")).toBe("Waiting for the waiter's signature.");
  expect(visitNote("cancelled", { ...facts, cancel_reason: "timed_out" }, "en")).toBeTruthy();
  expect(visitNote("cancelled", facts, "en")).toBeTruthy();
});
