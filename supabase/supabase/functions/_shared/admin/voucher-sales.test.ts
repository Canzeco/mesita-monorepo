// MESITA-5138: voucher sales by size/week/place, and the dispute alert.
import { assertEquals } from "jsr:@std/assert@1";
import { type DisputeInput, type SoldVoucher, voucherDisputes, voucherSalesByWeek, weekStartOf, windowStartMs } from "./voucher-sales.ts";

const NAMES: Record<string, string> = { p1: "La Terraza", p2: "El Jardin" };
const nameOf = (id: string) => NAMES[id] ?? id;

Deno.test("weekStartOf is the ISO Monday, not the US Sunday", () => {
  assertEquals(weekStartOf("2026-11-30T10:00:00Z"), "2026-11-30"); // a Monday
  assertEquals(weekStartOf("2026-12-06T23:59:00Z"), "2026-11-30"); // the following Sunday
  assertEquals(weekStartOf("2026-12-01T00:00:00Z"), "2026-11-30");
});

function voucher(over: Partial<SoldVoucher>): SoldVoucher {
  return { id: "v1", place_id: "p1", voucher: "voucher_200", amount_cents: 10000, bonus_cents: 1000, currency: "mxn", paid_at: "2026-11-30T12:00:00Z", ...over };
}

const NOW = Date.parse("2026-12-01T00:00:00Z");

Deno.test("sales: grouped by week and place, Welcome/Small/Medium/Big each their own bucket", () => {
  const weeks = voucherSalesByWeek(
    [
      voucher({ id: "a", place_id: "p1", voucher: "voucher_200", amount_cents: 10000, bonus_cents: 1000 }),
      voucher({ id: "b", place_id: "p1", voucher: "voucher_welcome", amount_cents: 10000, bonus_cents: 5000 }),
      voucher({ id: "c", place_id: "p2", voucher: "voucher_5000", amount_cents: 1000000, bonus_cents: 500000, paid_at: "2026-12-01T09:00:00Z" }),
    ],
    nameOf,
    NOW,
  );
  assertEquals(weeks.length, 1);
  const w = weeks[0];
  assertEquals(w.week_start, "2026-11-30");
  assertEquals(w.total.small, { count: 1, amount_cents: 10000, bonus_cents: 1000 });
  assertEquals(w.total.welcome, { count: 1, amount_cents: 10000, bonus_cents: 5000 });
  assertEquals(w.total.big, { count: 1, amount_cents: 1000000, bonus_cents: 500000 });
  assertEquals(w.total.medium, { count: 0, amount_cents: 0, bonus_cents: 0 });
  // El Jardin's one Big (MX$1,500,000 total) outranks La Terraza's two small ones.
  assertEquals(w.places.map((r) => r.place_name), ["El Jardin", "La Terraza"]);
  assertEquals(w.places[1].small.count, 1);
  assertEquals(w.places[1].welcome.count, 1);
});

Deno.test("sales: a purchase outside the window, unpaid, or a voucher this page doesn't sell is dropped", () => {
  const weeks = voucherSalesByWeek(
    [
      voucher({ id: "old", paid_at: "2026-01-01T00:00:00Z" }), // outside 12 weeks
      voucher({ id: "unpaid", paid_at: null }),
      voucher({ id: "vip", voucher: "voucher_vip" }),
      voucher({ id: "none", voucher: null }),
    ],
    nameOf,
    NOW,
  );
  assertEquals(weeks, []);
});

Deno.test("sales: two currencies in the same week are two rows, never summed together", () => {
  const weeks = voucherSalesByWeek(
    [voucher({ id: "mx", currency: "mxn" }), voucher({ id: "us", place_id: "p2", currency: "usd", amount_cents: 500, bonus_cents: 50 })],
    nameOf,
    NOW,
  );
  assertEquals(weeks.length, 2);
  assertEquals(weeks.map((w) => w.currency).sort(), ["mxn", "usd"]);
});

Deno.test("sales: weeks sort newest first", () => {
  const weeks = voucherSalesByWeek(
    [voucher({ id: "a", paid_at: "2026-11-23T12:00:00Z" }), voucher({ id: "b", paid_at: "2026-11-30T12:00:00Z" })],
    nameOf,
    NOW,
  );
  assertEquals(weeks.map((w) => w.week_start), ["2026-11-30", "2026-11-23"]);
});

function disputeRow(over: Partial<DisputeInput>): DisputeInput {
  return {
    id: "v1", place_id: "p1", voucher: "voucher_5000", amount_cents: 1000000, bonus_cents: 500000, currency: "mxn",
    paid_at: "2026-11-20T12:00:00Z", status: "needs_review", dispute_status: "needs_response", disputed_at: "2026-11-25T08:00:00Z",
    ...over,
  };
}

Deno.test("disputes: only a voucher purchase that was ever disputed is listed, newest first", () => {
  const rows = voucherDisputes(
    [
      disputeRow({ id: "old", disputed_at: "2026-11-10T00:00:00Z" }),
      disputeRow({ id: "new", disputed_at: "2026-11-28T00:00:00Z" }),
      disputeRow({ id: "clean", dispute_status: null, disputed_at: null }),
      disputeRow({ id: "no_voucher", voucher: null }),
    ],
    nameOf,
    NOW,
  );
  assertEquals(rows.map((r) => r.id), ["new", "old"]);
  assertEquals(rows[0].place_name, "La Terraza");
  assertEquals(rows[0].size, "big");
});

Deno.test("disputes: lost sorts before an open one at the same moment; Big before a smaller size", () => {
  const rows = voucherDisputes(
    [
      disputeRow({ id: "small_open", voucher: "voucher_200", dispute_status: "needs_response", disputed_at: "2026-11-28T00:00:00Z" }),
      disputeRow({ id: "big_lost", voucher: "voucher_5000", dispute_status: "lost", disputed_at: "2026-11-28T00:00:00Z" }),
      disputeRow({ id: "big_open", voucher: "voucher_5000", dispute_status: "needs_response", disputed_at: "2026-11-28T00:00:00Z" }),
    ],
    nameOf,
    NOW,
  );
  assertEquals(rows.map((r) => r.id), ["big_lost", "big_open", "small_open"]);
});

// MESITA-5582: the page prints the catalog's word, so the row carries the
// catalog's status, decided by the catalog's own mapper.
Deno.test("disputes: each row carries the purchase's status from the ticket catalog", () => {
  const bonusAt: Record<string, string> = { won_bonus_ahead: "2026-12-02T00:00:00Z", won_bonus_landed: "2026-11-21T00:00:00Z" };
  const rows = voucherDisputes(
    [
      disputeRow({ id: "open", status: "paid", dispute_status: "needs_response" }),
      disputeRow({ id: "under_review", status: "paid", dispute_status: "under_review" }),
      disputeRow({ id: "won_bonus_ahead", status: "paid", dispute_status: "won" }),
      disputeRow({ id: "won_bonus_landed", status: "paid", dispute_status: "won" }),
      disputeRow({ id: "won_no_bonus", status: "paid", dispute_status: "won" }),
      disputeRow({ id: "lost", status: "refunded", dispute_status: "lost" }),
      disputeRow({ id: "lost_partly", status: "partly_refunded", dispute_status: "lost" }),
      disputeRow({ id: "lost_uncovered", status: "needs_review", dispute_status: "lost" }),
      disputeRow({ id: "refunded_first", status: "refunded", dispute_status: "needs_response" }),
      disputeRow({ id: "part_then_open", status: "partly_refunded", dispute_status: "needs_response" }),
      disputeRow({ id: "uncovered_then_open", status: "needs_review", dispute_status: "under_review" }),
      disputeRow({ id: "off_catalog", status: "something_new", dispute_status: "lost" }),
    ],
    nameOf,
    NOW,
    (id) => bonusAt[id] ?? null,
  );
  assertEquals(Object.fromEntries(rows.map((r) => [r.id, r.ticket_status])), {
    open: "disputed",
    under_review: "disputed",
    won_bonus_ahead: "paid_bonus_pending",
    won_bonus_landed: "completed",
    won_no_bonus: "completed",
    lost: "refunded",
    lost_partly: "refunded",
    lost_uncovered: "refunded",
    refunded_first: "refunded",
    part_then_open: "disputed",
    uncovered_then_open: "disputed",
    off_catalog: null,
  });
});

// MESITA-5643, money: the bank ruled against the place, and the purchase is
// still stored `paid` because the reversal was never written (the refund RPC
// threw, or the charge matched no purchase). The alert must not say the sale
// stands, whatever the bonus clock says.
Deno.test("disputes: a lost dispute on a purchase still stored paid reads Disputed, never Completed or Paid, bonus pending", () => {
  const bonusAt: Record<string, string> = { lost_bonus_ahead: "2026-12-30T00:00:00Z", lost_bonus_landed: "2026-11-21T00:00:00Z" };
  const rows = voucherDisputes(
    [
      disputeRow({ id: "lost_bonus_ahead", status: "paid", dispute_status: "lost" }),
      disputeRow({ id: "lost_bonus_landed", status: "paid", dispute_status: "lost" }),
      disputeRow({ id: "lost_no_bonus", status: "paid", dispute_status: "lost" }),
    ],
    nameOf,
    NOW,
    (id) => bonusAt[id] ?? null,
  );
  assertEquals(rows.length, 3);
  for (const r of rows) assertEquals(r.ticket_status, "disputed", r.id);
});

Deno.test("disputes: each row carries how much went back, so a part refund is told from a whole one", () => {
  const rows = voucherDisputes(
    [
      disputeRow({ id: "part", status: "partly_refunded", dispute_status: "lost", refunded_cents: 200000 }),
      disputeRow({ id: "whole", status: "refunded", dispute_status: "lost", refunded_cents: 1000000 }),
      disputeRow({ id: "none", status: "paid", dispute_status: "needs_response" }),
    ],
    nameOf,
    NOW,
  );
  assertEquals(Object.fromEntries(rows.map((r) => [r.id, r.refunded_cents])), { part: 200000, whole: 1000000, none: 0 });
});

Deno.test("disputes: with no bonus time given, a won dispute reads Completed", () => {
  const [row] = voucherDisputes([disputeRow({ status: "paid", dispute_status: "won" })], nameOf, NOW);
  assertEquals(row.ticket_status, "completed");
});

Deno.test("weeks are Mexico City weeks, and the window opens on a whole one (MESITA-6166)", () => {
  // Sunday 22:00 in Mexico City is Monday 04:00 UTC: still the old week.
  assertEquals(weekStartOf("2026-12-07T04:00:00Z"), "2026-11-30");
  assertEquals(weekStartOf("2026-12-07T06:00:00Z"), "2026-12-07");
  // Wed 2026-12-09 12:00 UTC: this week began Mon 2026-12-07 00:00 MX (06:00 UTC); 11 weeks back.
  assertEquals(new Date(windowStartMs(Date.parse("2026-12-09T12:00:00Z"))).toISOString(), "2026-09-21T06:00:00.000Z");
});
