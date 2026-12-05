import { visitStatus, voucherLines } from "./hub";
import { visitNote } from "./visit";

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
