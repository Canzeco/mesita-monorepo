// MESITA-5603: the admin voucher ticket carries the owner's breakdown to the
// centavo plus two staff-only lines, and the owner's answer carries neither
// (money; MVP test rule).
import { assertEquals } from "jsr:@std/assert@1";
import { adminVoucherLines, adminVoucherTicket, recentVoucherPurchases, type TicketPurchaseRow } from "./voucher-ticket.ts";
import { maskMonitorRow, withVoucherBreakdown } from "../business/monitor.ts";

const NOW = Date.parse("2026-12-04T19:00:00Z");
const BONUS = [
  { purchase_id: "v1", available_at: "2026-12-04T21:00:00+00:00" },
  { purchase_id: "other", available_at: "2027-01-01T00:00:00+00:00" },
];

function purchase(over: Partial<TicketPurchaseRow> = {}): TicketPurchaseRow {
  return {
    id: "v1",
    place_id: "p1",
    voucher: "voucher_1000",
    amount_cents: 100_000,
    bonus_cents: 15_000,
    currency: "mxn",
    status: "paid",
    dispute_status: null,
    paid_at: "2026-12-04T18:00:00+00:00",
    created_at: "2026-12-04T17:59:00+00:00",
    refunded_cents: 0,
    application_fee_cents: 5_000,
    fee_collected: "application_fee",
    pay_source: "express",
    pay_with: "apple_pay",
    stripe_fee_cents: 4_524,
    stripe_fee_currency: "mxn",
    stripe_fee_payer: "application",
    fee_refunded_cents: 0,
    ...over,
  };
}

/** The purchase's row as business-place-monitor-list answers it. */
function ownerRow(p: TicketPurchaseRow): Record<string, unknown> {
  const rows = withVoucherBreakdown([{ id: p.id, payload: { status: p.status, currency: p.currency }, customer: null, other_customer: null }], [p], BONUS);
  return maskMonitorRow(rows[0]);
}

Deno.test("the ticket's owner lines equal the owner's Monitor row for the same purchase, to the centavo", () => {
  for (const over of [{}, { amount_cents: 9_999, application_fee_cents: 333 }, { application_fee_cents: 0 }, { bonus_cents: 0 }, { pay_source: "card", pay_with: null }]) {
    const p = purchase(over);
    const ticket = adminVoucherTicket(p, BONUS, "La Terraza", NOW);
    const owner = ownerRow(p).payload as Record<string, unknown>;
    for (const [key, value] of Object.entries(ticket.breakdown)) assertEquals(owner[key], value, key);
  }
  const t = adminVoucherTicket(purchase(), BONUS, "La Terraza", NOW);
  assertEquals(t.breakdown, {
    paid_cents: 100_000,
    place_share_cents: 95_000,
    mesita_share_cents: 5_000,
    credits_now_cents: 100_000,
    bonus_cents: 15_000,
    bonus_available_at: "2026-12-04T21:00:00+00:00",
    credit_line_cents: 115_000,
    payment_method: "apple_pay",
    payment_ref: null,
  });
  assertEquals([t.place_name, t.size, t.ticket_status], ["La Terraza", "medium", "paid_bonus_pending"]);
});

Deno.test("Mesita's net is its share less Stripe's fee when Mesita paid Stripe", () => {
  const t = adminVoucherTicket(purchase(), BONUS, "La Terraza", NOW);
  assertEquals(t.admin, { stripe_fee_cents: 4_524, stripe_fee_currency: "mxn", stripe_fee_payer: "application", mesita_net_cents: 476, mesita_fee_refunded_cents: 0, mesita_fee_at_charge: true });
  // The spec's MX$100 voucher: MX$5.00 less MX$7.66 is a loss, and reads as one.
  const small = adminVoucherLines(purchase({ amount_cents: 10_000, application_fee_cents: 500, stripe_fee_cents: 766 }), 500);
  assertEquals(small.mesita_net_cents, -266);
});

Deno.test("when the place paid Stripe, Mesita's net is its whole share", () => {
  const a = adminVoucherLines(purchase({ stripe_fee_payer: "account" }), 5_000);
  assertEquals([a.stripe_fee_cents, a.stripe_fee_payer, a.mesita_net_cents], [4_524, "account", 5_000]);
});

Deno.test("a purchase with no stored Stripe fee answers null for the fee and the net, never zero", () => {
  const a = adminVoucherLines(purchase({ stripe_fee_cents: null, stripe_fee_currency: null, stripe_fee_payer: null }), 5_000);
  assertEquals(a, { stripe_fee_cents: null, stripe_fee_currency: null, stripe_fee_payer: null, mesita_net_cents: null, mesita_fee_refunded_cents: 0, mesita_fee_at_charge: true });
});

Deno.test("a refund that returned Mesita's fee takes it out of the net; Stripe keeps its own fee", () => {
  // Half refunded: Stripe gave back MX$25 of Mesita's MX$50, and keeps its MX$45.24.
  const half = adminVoucherLines(purchase({ status: "partly_refunded", refunded_cents: 50_000, fee_refunded_cents: 2_500 }), 5_000);
  assertEquals([half.mesita_fee_refunded_cents, half.mesita_net_cents], [2_500, 2_500 - 4_524]);
  // The place paid Stripe: the net is what Mesita kept of its share.
  assertEquals(adminVoucherLines(purchase({ stripe_fee_payer: "account", fee_refunded_cents: 5_000 }), 5_000).mesita_net_cents, 0);
  // A returned fee is never more than the share.
  assertEquals(adminVoucherLines(purchase({ stripe_fee_payer: "account", fee_refunded_cents: 9_000 }), 5_000).mesita_net_cents, 0);
  // An old row without the column reads as nothing returned.
  assertEquals(adminVoucherLines(purchase({ fee_refunded_cents: null }), 5_000).mesita_net_cents, 476);
});

Deno.test("the net is unknown without a share, or with a fee in another currency", () => {
  assertEquals(adminVoucherLines(purchase({ application_fee_cents: 0 }), null).mesita_net_cents, null);
  assertEquals(adminVoucherLines(purchase({ stripe_fee_currency: "usd" }), 5_000).mesita_net_cents, null);
  assertEquals(adminVoucherLines(purchase({ fee_collected: "invoice" }), 5_000).mesita_fee_at_charge, false);
});

Deno.test("the Business Console answer for the same purchase has neither Stripe's fee nor Mesita's net", () => {
  const owner = JSON.stringify(ownerRow(purchase()));
  assertEquals(/stripe_fee|mesita_net|fee_at_charge/.test(owner), false, owner);
  // Nor can it: the code that builds the owner's rows never names them.
  for (const file of ["../business/monitor.ts", "../business/monitor-list.ts", "../../business-place-monitor-list/index.ts"]) {
    const src = Deno.readTextFileSync(new URL(file, import.meta.url));
    assertEquals(/stripe_fee|mesita_net|voucher-ticket/.test(src), false, file);
  }
});

Deno.test("the list of tickets to open is the newest sold vouchers the page sells", () => {
  const sold = [
    { id: "a", place_id: "p1", voucher: "voucher_200", amount_cents: 20_000, bonus_cents: 2_000, currency: "MXN", paid_at: "2026-12-01T10:00:00Z" },
    { id: "b", place_id: "p2", voucher: "voucher_5000", amount_cents: 1_000_000, bonus_cents: 500_000, currency: "mxn", paid_at: "2026-12-03T10:00:00Z" },
    { id: "c", place_id: "p1", voucher: "voucher_retired", amount_cents: 1, bonus_cents: 0, currency: "mxn", paid_at: "2026-12-04T10:00:00Z" },
    { id: "d", place_id: "p1", voucher: "voucher_200", amount_cents: 10_000, bonus_cents: 1_000, currency: "mxn", paid_at: null },
  ];
  const rows = recentVoucherPurchases(sold, (id) => (id === "p1" ? "La Terraza" : "El Jardin"));
  assertEquals(rows.map((r) => [r.id, r.size, r.place_name, r.currency]), [["b", "big", "El Jardin", "mxn"], ["a", "small", "La Terraza", "mxn"]]);
  assertEquals(recentVoucherPurchases(sold, (id) => id, 1).map((r) => r.id), ["b"]);
});
