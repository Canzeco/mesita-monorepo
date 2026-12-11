import { describe, expect, it } from "vitest";

import type { PlaceMoney } from "../place-detail";
import { offerSlides, prepayPreviewPct, previewOrder, previewVoucherOf } from "./offers";
import { mesitaRowState, PREPAY_PAUSED } from "./mesita-row";

const BASE: PlaceMoney = {
  charges_enabled: false,
  mesita_pay: false,
  vouchers: { voucher_welcome: false, voucher_200: false, voucher_1000: false, voucher_5000: false },
  test_mode: true,
  currency: "mxn",
  sell: [],
  unavailable: {},
  catalog: {},
  balance: { available_cents: 0, pending_cents: 0, held_cents: 0, spendable_cents: 0 },
};

// Money promises (MESITA-3581, MESITA-4151): an offer shows only when the
// place runs it, with the place's real rate, never a typed-in promise.
describe("offerSlides", () => {
  it("shows nothing for a place that runs nothing", () => {
    expect(offerSlides(null)).toEqual([]);
    expect(offerSlides({ sell: [] })).toEqual([]);
  });

  it("shows Prepay only: cashback is off in the MVP (MESITA-5145)", () => {
    const slides = offerSlides({
      sell: ["voucher_200", "voucher_5000", "voucher_story", "voucher_welcome"],
      voucher_pct: { voucher_200: 10, voucher_5000: 20, voucher_welcome: 50 },
    });
    expect(slides.map((s) => `${s.lead} ${s.pill}`)).toEqual(["Prepay +20% Bonus"]);
    expect(slides.map((s) => s.section)).toEqual(["prepayment"]);
    // One voucher, the preview's (Big first, MESITA-6667): never Welcome, even when the server sells it (MESITA-6212).
    expect(slides[0]?.voucher).toBe("voucher_5000");
    // Prepay is the Pay Bill green, never purple.
    expect(slides[0]?.tone).toContain("#00D66F");
    // The row's number is the one shown; a voucher it names no number for shows no bonus.
    expect(offerSlides({ sell: ["voucher_200"] })).toEqual([]);
    expect(offerSlides({ sell: ["voucher_200", "voucher_5000"], voucher_pct: { voucher_200: 20, voucher_5000: 60 } })[0]?.pill).toBe("+60% Bonus");
  });
});

describe("mesitaRowState", () => {
  it("is Off for a place that takes no bookings and offers nothing", () => {
    const s = mesitaRowState({ reservations_enabled: false, money: BASE });
    expect(s.reserve.works).toBe(false);
    expect(s.offers).toEqual({ works: false, loading: false, slides: [] });
  });

  it("works with one slide, and says paused while Mesita pauses sales", () => {
    const small = { voucher_200: { price_cents: 10000, bonus_cents: 1000, credit_cents: 11000, available_after_sec: 10800 } };
    expect(mesitaRowState({ money: { ...BASE, sell: ["voucher_200"], catalog: small } }).offers.works).toBe(true);
    const paused = mesitaRowState({ money: { ...BASE, unavailable: { voucher_200: "paused" } } });
    expect(paused.offers).toMatchObject({ works: false, note: PREPAY_PAUSED });
  });

  it("waits quietly while the first read is out", () => {
    expect(mesitaRowState({ money: undefined }, true).offers).toEqual({ works: false, loading: true, slides: [] });
  });
});

// The place screen's Offers box (MESITA-6374): one still slide, "Prepay up
// to" over the best bonus the guest can buy here. Money-facing: a Sold out
// voucher never sets the number, so the box never promises a bonus the
// place cannot sell.
describe("rowOfferSlides", () => {
  // The package since MESITA-6667: Small MX$200 +10%, Big MX$2,000 +20%.
  // Medium keeps its catalog line and is off sale.
  const CATALOG: PlaceMoney["catalog"] = {
    voucher_200: { price_cents: 20000, bonus_cents: 2000, credit_cents: 22000, available_after_sec: 3600 },
    voucher_1000: { price_cents: 100000, bonus_cents: 20000, credit_cents: 120000, available_after_sec: 3600 },
    voucher_5000: { price_cents: 200000, bonus_cents: 40000, credit_cents: 240000, available_after_sec: 3600 },
  };
  const row = (money: Partial<PlaceMoney>) => mesitaRowState({ money: { ...BASE, catalog: CATALOG, ...money } }).offers.slides;
  const ALL: PlaceMoney["sell"] = ["voucher_200", "voucher_5000"];
  const MAX = { max_qty: 0 };

  it("is the highest bonus on sale that is not Sold out, and opens on it", () => {
    const slides = row({ sell: ALL, stock: { voucher_5000: { state: "sold_out", ...MAX } } });
    expect(slides).toHaveLength(1);
    expect(`${slides[0]?.lead} / ${slides[0]?.pill}`).toBe("Prepay up to / +10% Bonus");
    expect(slides[0]?.voucher).toBe("voucher_200");
    expect(row({ sell: ALL })[0]).toMatchObject({ pill: "+20% Bonus", voucher: "voucher_5000" });
  });

  it("falls back to the best on sale when every voucher is Sold out", () => {
    const out = { voucher_200: { state: "sold_out" as const, ...MAX }, voucher_5000: { state: "sold_out" as const, ...MAX } };
    expect(row({ sell: ALL, stock: out })[0]).toMatchObject({ pill: "+20% Bonus", voucher: "voucher_5000" });
  });

  it("never counts a voucher the place does not sell, nor one without a catalog line, nor Medium (off sale, MESITA-6667)", () => {
    expect(row({ sell: ["voucher_200"] })[0]).toMatchObject({ pill: "+10% Bonus", voucher: "voucher_200" });
    expect(row({ sell: ALL, catalog: { voucher_200: CATALOG.voucher_200 } })[0]).toMatchObject({ pill: "+10% Bonus", voucher: "voucher_200" });
    // An old server that still lists Medium in `sell`: it never sets the box.
    expect(row({ sell: ["voucher_200", "voucher_1000"], catalog: { ...CATALOG, voucher_1000: { ...CATALOG.voucher_1000!, bonus_cents: 50000 } } })[0]).toMatchObject({ pill: "+10% Bonus", voucher: "voucher_200" });
    expect(row({ sell: ["voucher_1000"] })).toEqual([]);
    expect(row({ sell: [] })).toEqual([]);
  });
});

// THE PREVIEW (MESITA-5134): the Prepay preview shows ONE voucher, the first
// the place sells in the fixed order Big → Small (MESITA-6667; Welcome is
// gone, MESITA-6212, and Medium, MESITA-6667), at its catalog price (never
// one worked out from a key name), and nothing while vouchers are not on sale.
describe("the Prepay preview", () => {
  const CATALOG: PlaceMoney["catalog"] = {
    voucher_welcome: { price_cents: 20000, bonus_cents: 10000, credit_cents: 30000, available_after_sec: 10800 },
    voucher_200: { price_cents: 20000, bonus_cents: 2000, credit_cents: 22000, available_after_sec: 10800 },
    voucher_1000: { price_cents: 100000, bonus_cents: 20000, credit_cents: 120000, available_after_sec: 10800 },
    voucher_5000: { price_cents: 200000, bonus_cents: 40000, credit_cents: 240000, available_after_sec: 10800 },
  };
  const slides = (money: Partial<PlaceMoney>) => mesitaRowState({ money: { ...BASE, catalog: CATALOG, ...money } }).offers.slides.map((s) => `${s.lead} / ${s.pillShort}`);

  it("picks Big, then Small; never Welcome or Medium, even when the server sells them (MESITA-6212, MESITA-6667)", () => {
    expect(previewVoucherOf({ sell: ["voucher_5000", "voucher_200", "voucher_1000", "voucher_welcome"] })).toBe("voucher_5000");
    expect(previewVoucherOf({ sell: ["voucher_welcome"] })).toBeNull();
    expect(previewVoucherOf({ sell: ["voucher_1000"] })).toBeNull();
    expect(previewVoucherOf({ sell: ["voucher_200", "voucher_1000"] })).toBe("voucher_200");
    expect(previewVoucherOf({ sell: ["voucher_5000", "voucher_200"] })).toBe("voucher_5000");
    expect(previewVoucherOf({ sell: ["voucher_200"] })).toBe("voucher_200");
    expect(previewVoucherOf({ sell: [] })).toBeNull();
    expect(previewVoucherOf({ sell: ["voucher_5000"], vouchers_on_sale: false })).toBeNull();
    // "Prepay N%" is that voucher's bonus.
    const pct = { voucher_welcome: 50, voucher_200: 10, voucher_1000: 20, voucher_5000: 20 };
    expect(prepayPreviewPct({ sell: ["voucher_200", "voucher_5000"], voucher_pct: pct })).toBe(20);
    expect(prepayPreviewPct({ sell: ["voucher_200", "voucher_1000"], voucher_pct: pct })).toBe(10);
    expect(prepayPreviewPct({ sell: ["voucher_welcome", "voucher_200"], voucher_pct: pct })).toBe(10);
  });

  it("walks Admin's preview order and never hides a voucher on a bad order (MESITA-5158)", () => {
    const all = ["voucher_5000", "voucher_200", "voucher_1000", "voucher_welcome"];
    // Small first: Small leads.
    expect(previewVoucherOf({ sell: all, preview_order: ["voucher_200", "voucher_1000", "voucher_5000", "voucher_welcome"] })).toBe("voucher_200");
    // An old order that still names Welcome and Medium first: both are skipped (MESITA-6212, MESITA-6667).
    expect(previewVoucherOf({ sell: all, preview_order: ["voucher_welcome", "voucher_1000", "voucher_200", "voucher_5000"] })).toBe("voucher_200");
    // Duplicated or partial order: known keys once, the rest appended in the fixed order.
    expect(previewOrder(["voucher_200", "voucher_200", "nope"])).toEqual(["voucher_200", "voucher_5000", "voucher_1000"]);
    expect(previewVoucherOf({ sell: ["voucher_5000"], preview_order: ["voucher_200"] })).toBe("voucher_5000");
    // No order sent (an older server): the fixed order.
    expect(previewVoucherOf({ sell: all, preview_order: null })).toBe("voucher_5000");
  });

  it("never lets Welcome or Medium set the Offers box, even when the server sells them (MESITA-6212, MESITA-6667)", () => {
    expect(slides({ sell: ["voucher_welcome", "voucher_1000", "voucher_200"] })).toEqual(["Prepay up to / +10% Bonus"]);
    expect(slides({ sell: ["voucher_welcome", "voucher_1000"] })).toEqual([]);
  });

  it("shows no voucher without a catalog line (no price from a key name)", () => {
    expect(slides({ sell: ["voucher_200"], catalog: {} })).toEqual([]);
  });

  it("shows no Prepay while vouchers are not on sale", () => {
    expect(slides({ sell: ["voucher_200"], vouchers_on_sale: false })).toEqual([]);
  });
});
