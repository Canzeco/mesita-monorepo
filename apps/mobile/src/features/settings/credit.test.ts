import type { WalletRead } from "@/features/wallet";

import { creditFrom } from "./credit";

const NOW = Date.parse("2026-12-12T12:00:00.000Z");
const bought = "2026-12-12T10:00:00.000Z";
const lands = "2026-12-12T13:00:00.000Z";

function read(entries: object[], purchases: object[] = []): WalletRead {
  return {
    test_mode: false,
    can_send: true,
    balances: [{ place_id: "p1", place: { id: "p1", name: "Casa" }, currency: "mxn", available_cents: 1, spendable_cents: 1, pending_cents: 0, entries }],
    gifts: [],
    purchases,
  } as unknown as WalletRead;
}

const paid = { id: "e1", kind: "voucher", amount_cents: 200000, at: bought, pending: false, purchase_id: "u1" };
const bonus = { id: "e2", kind: "bonus", amount_cents: 40000, at: bought, pending: true, available_at: lands, purchase_id: "u1" };
const refund = { id: "e3", kind: "reversal", amount_cents: -240000, at: lands, pending: false, purchase_id: "u1", refunded_cents: 200000 };
const values = (c: ReturnType<typeof creditFrom>) => c?.facts.map((f) => f.value);

test("a held bonus is not in the big value until it lands", () => {
  expect(creditFrom(read([paid, bonus]), "p1", "e1", NOW)).toMatchObject({ kind: "ready", big: "MX$2,000", steps: { at: 2 } });
  expect(creditFrom(read([paid, { ...bonus, pending: false }]), "p1", "e1", NOW)).toMatchObject({ kind: "ready", big: "MX$2,400", steps: { at: 3 } });
});

test("a purchase, its bonus and its refund open one ticket, with what went back to the card", () => {
  const wallet = read([paid, { ...bonus, pending: false }, refund]);
  const tickets = ["e1", "e2", "e3", "u1"].map((key) => creditFrom(wallet, "p1", key, NOW));
  for (const ticket of tickets) expect(ticket).toEqual(tickets[0]);
  expect(tickets[0]).toMatchObject({ kind: "refunded", big: "MX$2,000" });
  expect(values(tickets[0])).toEqual(["MX$2,000", "MX$2,000", "MX$2,400"]);
});

test("a purchase with no credit yet never reads as credit, and opens its ticket once paid", () => {
  const purchase = { purchase_id: "u1", place_id: "p1", amount_cents: 200000, bonus_cents: 40000, currency: "mxn", created_at: bought, place: { name: "Casa" } };
  const failed = creditFrom(read([], [{ ...purchase, ticket_status: "failed" }]), "p1", "u1", NOW);
  expect(failed).toMatchObject({ kind: "failed", canPay: false });
  expect(values(failed)).toEqual(["MX$0"]);
  expect(creditFrom(read([], [{ ...purchase, ticket_status: "processing" }]), "p1", "u1", NOW)).toMatchObject({ kind: "processing", canPay: false });
  expect(creditFrom(read([paid, bonus]), "p1", "u1", NOW)).toMatchObject({ kind: "ready" });
});
