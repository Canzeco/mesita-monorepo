// Money (MESITA-7726, the twin of web-business lib/special.test.ts): what a
// place reads about Special vouchers on the phone. The shares and the count
// are the server's, never worked out here; and with the Special gate off
// (no `special`, no `voucher_kind`) every screen reads as it did before.
import type { MonitorRow } from "../monitor/model";
import { voucherKind, voucherName, voucherTicket } from "../monitor/voucher";
import { readSpecialPayments, specialSwitchRows } from "./special";

// The catalog's sentence with its values, so a test reads which numbers went in.
const t = (key: string, values?: Record<string, unknown>) => (values ? `${key} ${JSON.stringify(values)}` : key);

const row = (payload: Record<string, unknown>) =>
  ({ id: "0b6f8a52-1c1d-4f0a-9c55-6f6f3a1f2e11", at: "2026-12-04T18:00:00Z", rank: 0, customer: "a".repeat(32), other_customer: null, guest: "Ana", currency: "MXN", other: null, payload, links: [] }) as unknown as MonitorRow;

// Odd figures on purpose: no share here is 10% or 90% of anything.
const SALE = { status: "paid", ticket_status: "paid", voucher: "special_small", amount_cents: 20_000, paid_cents: 20_000, place_share_cents: 2_137, mesita_share_cents: 17_863, credits_now_cents: 20_000, bonus_cents: 6_666, bonus_available_at: "2026-12-04T21:00:00Z", credit_line_cents: 26_666, payment_method: "card" };
const BLOCK = {
  capacity: { limit_cents: 4_000_000, used_cents: 1_926_666, currency: "mxn" },
  lines: [{ id: "l1", seq: 1, kind: "signed", state: "live", local_cents: 4_000_000, usd_cents: 200_000, currency: "MXN", signed_at: "2026-12-01T12:00:00Z" }],
  catalog: null,
  decision: { line_id: "l9", decision: "rejected", usd_cents: 500_000, local_cents: 10_000_000, currency: "mxn", note: " " },
  advance: "selling",
  offers: [
    { voucher: "special_small", price_cents: 20_000, bonus_cents: 6_666, credit_cents: 26_666, your_share_cents: 2_137, mesita_share_cents: 17_863, left_count: 75 },
    { voucher: "special_big", price_cents: 200_000, bonus_cents: 66_660, credit_cents: 266_660, your_share_cents: 21_370, mesita_share_cents: 178_630, left_count: 0 },
  ],
};

test("a Special row on Activity shows Your share and Mesita's share as the server's two numbers", () => {
  const ticket = voucherTicket(row({ ...SALE, voucher_kind: "special" }), "America/Mexico_City", t)!;
  expect(ticket.paid!.parts).toMatchObject([
    { label: "monitor.label.yourShare", cents: 2_137, amount: "MX$21.37" },
    { label: "monitor.label.mesitasShare", cents: 17_863, amount: "MX$178.63" },
  ]);
  const field = (label: string) => ticket.fields.find((f) => f.label === label)?.value;
  expect(field("monitor.label.yourShare")).toBe("MX$21.37");
  expect(field("monitor.label.mesitasShare")).toBe("MX$178.63");
  expect(field("monitor.label.menuAdvanceCredit")).toBe("MX$266.66");
  expect(ticket.fields.map((f) => f.label)).not.toContain("Credit line drawn");
  expect(voucherName("special_small", voucherKind("special"))).toBe("Special · Small");
  expect(voucherName("voucher_5000", voucherKind("standard"))).toBe("Standard · Big");
  expect(voucherName("bid", voucherKind("bid"))).toBe("Bid");
});

test("with the gate off a voucher row reads as before, and Sell has no Special row", () => {
  const off = row(SALE);
  expect(voucherKind(off.payload.voucher_kind)).toBeNull();
  expect(voucherName(off.payload.voucher, voucherKind(off.payload.voucher_kind))).toBe("Voucher");
  expect(voucherName("voucher_200")).toBe("Small Voucher");
  const ticket = voucherTicket(off, "America/Mexico_City", t)!;
  expect(ticket.paid!.parts.map((p) => p.label)).toEqual(["Place", "Mesita"]);
  const labels = ticket.fields.map((f) => f.label);
  expect(labels).toEqual(expect.arrayContaining(["Place share (accrued)", "Mesita share (accrued)", "Credit line drawn"]));
  expect(labels.join(" ")).not.toMatch(/yourShare|mesitasShare|menuAdvance|Special/);
  expect(readSpecialPayments(undefined)).toBeNull();
  expect(specialSwitchRows(null, "MXN", t)).toEqual([]);
});

test("Sell lists Special with the server's shares and count, and no switch", () => {
  const special = readSpecialPayments(BLOCK)!;
  expect(special.capacity).toEqual({ limit_cents: 4_000_000, used_cents: 1_926_666, currency: "MXN" });
  expect(special.decision).toEqual({ lineId: "l9", decision: "rejected", usdCents: 500_000, localCents: 10_000_000, currency: "MXN", note: null });
  const rows = specialSwitchRows(special, "MXN", t);
  expect(rows.map((r) => r.key)).toEqual(["special_small", "special_big"]);
  expect(rows[0].explanation).toBe(`offers.specialExplain ${JSON.stringify({ pays: "MX$200", gets: "MX$266.66", yours: "MX$21.37", mesita: "MX$178.63" })}`);
  expect(rows[0].status).toBe(`offers.specialLeft ${JSON.stringify({ count: 75 })}`);
  expect(rows[0].statusTone).toBe("stock");
  expect(rows[1].status).toBe("offers.specialSoldOut");
  for (const r of rows) {
    expect(r.onToggle).toBeUndefined();
    expect(r.noFee).toBe(true);
  }
});

test("never says Mesita paid while no Mesita Capital purchase was, and a stop outranks the count", () => {
  const rowsOf = (over: Record<string, unknown>) => specialSwitchRows(readSpecialPayments({ ...BLOCK, ...over }), "MXN", t);
  expect(rowsOf({ advance: "none" })[0].explanation).toContain("offers.specialExplainNoAdvance ");
  // Small has 75 left and Big 0; both read the one reason.
  for (const r of rowsOf({ stopped: "owner" })) expect([r.status, r.note]).toEqual(["offers.specialNone", "offers.specialStoppedOwner"]);
  for (const r of rowsOf({ stopped: "mesita" })) expect([r.status, r.note]).toEqual(["offers.paused", "offers.specialStoppedMesita"]);
  for (const r of rowsOf({ stopped: "a_new_reason" })) expect([r.status, r.note]).toEqual(["offers.specialNone", "offers.specialStoppedOther"]);
});

test("an offer whose two shares are not its price is dropped, never shown half right", () => {
  expect(readSpecialPayments({ ...BLOCK, offers: [{ ...BLOCK.offers[0], mesita_share_cents: 17_000 }] })!.offers).toEqual([]);
});
