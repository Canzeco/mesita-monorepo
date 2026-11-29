import { describe, expect, it } from "vitest";

import type { PlaceMoney } from "../place-detail";
import { offerSlides, prepayPreviewPct, previewOrder, previewVoucherOf, welcomeHidesSmall } from "./offers";
import { mesitaRowState, PREPAY_PAUSED } from "./mesita-row";

const BASE: PlaceMoney = {
  charges_enabled: false,
  mesita_pay: false,
  vouchers: { voucher_welcome: false, voucher_200: false, voucher_1000: false, voucher_5000: false, voucher_vip: false },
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
      cashback_pct: 10,
      cashback_flat: false,
    });
    expect(slides.map((s) => `${s.lead} ${s.pill}`)).toEqual(["Prepay +50% Bonus"]);
    expect(slides.map((s) => s.section)).toEqual(["prepayment"]);
    // One voucher, the preview's: Welcome first (MESITA-5134).
    expect(slides[0]?.voucher).toBe("voucher_welcome");
    // Prepay is the Pay Bill green, never purple.
    expect(slides[0]?.tone).toContain("#00D66F");
    // The row's number wins over the default.
    expect(offerSlides({ sell: ["voucher_200", "voucher_5000"], voucher_pct: { voucher_200: 20, voucher_5000: 60 } })[0]?.pill).toBe("+20% Bonus");
    // A cashback rate alone draws nothing.
    expect(offerSlides({ sell: [], cashback_pct: 5, cashback_flat: true })).toEqual([]);
    expect(offerSlides({ sell: [], cashback: { welcome_bps: 1000, returning_bps: 500 } })).toEqual([]);
    expect(offerSlides({ sell: [], cashback_pct: 20, welcome_pct: 20, returning_pct: 10 })).toEqual([]);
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

// The place screen's Offers box (MESITA-5120): one offer a slide, what you
// do over what you get, with the place's real prices and bonuses.
describe("rowOfferSlides", () => {
  it("reads every voucher on sale, the preview's first, never a cashback slide (MESITA-5145, MESITA-5163)", () => {
    const slides = mesitaRowState({
      money: {
        ...BASE,
        sell: ["voucher_1000", "voucher_200"],
        catalog: {
          voucher_200: { price_cents: 20000, bonus_cents: 2000, credit_cents: 22000, available_after_sec: 3600 },
          voucher_1000: { price_cents: 100000, bonus_cents: 40000, credit_cents: 140000, available_after_sec: 3600 },
        },
        cashback: { welcome_bps: 1000, returning_bps: 500, returning_vip_bps: 0, welcome_vip_bps: 0, line: "returning" },
      },
    }).offers.slides;
    expect(slides.map((s) => `${s.lead} / ${s.pillShort}`)).toEqual(["Prepay $1,000MX / +40% Bonus", "Prepay $200MX / +10% Bonus"]);
    expect(slides.map((s) => s.voucher ?? null)).toEqual(["voucher_1000", "voucher_200"]);
  });
});

// THE PREVIEW (MESITA-5134): the purple Prepay preview shows ONE voucher,
// the first the place sells in the fixed order Welcome → Medium → Small →
// Big, at its catalog price (never one worked out from a key name), and
// nothing while vouchers are not on sale.
describe("the Prepay preview", () => {
  const CATALOG: PlaceMoney["catalog"] = {
    voucher_welcome: { price_cents: 10000, bonus_cents: 5000, credit_cents: 15000, available_after_sec: 10800 },
    voucher_200: { price_cents: 10000, bonus_cents: 1000, credit_cents: 11000, available_after_sec: 10800 },
    voucher_1000: { price_cents: 100000, bonus_cents: 15000, credit_cents: 115000, available_after_sec: 10800 },
    voucher_5000: { price_cents: 1000000, bonus_cents: 500000, credit_cents: 1500000, available_after_sec: 10800 },
  };
  const slides = (money: Partial<PlaceMoney>) => mesitaRowState({ money: { ...BASE, catalog: CATALOG, ...money } }).offers.slides.map((s) => `${s.lead} / ${s.pillShort}`);

  it("picks Welcome, then Medium, then Small, then Big", () => {
    expect(previewVoucherOf({ sell: ["voucher_5000", "voucher_200", "voucher_1000", "voucher_welcome"] })).toBe("voucher_welcome");
    expect(previewVoucherOf({ sell: ["voucher_5000", "voucher_200", "voucher_1000"] })).toBe("voucher_1000");
    expect(previewVoucherOf({ sell: ["voucher_5000", "voucher_200"] })).toBe("voucher_200");
    expect(previewVoucherOf({ sell: ["voucher_5000"] })).toBe("voucher_5000");
    expect(previewVoucherOf({ sell: ["voucher_vip"] })).toBeNull();
    expect(previewVoucherOf({ sell: ["voucher_1000"], vouchers_on_sale: false })).toBeNull();
    // "Prepay N%" is that voucher's bonus, not the best one.
    expect(prepayPreviewPct({ sell: ["voucher_200", "voucher_5000"] })).toBe(10);
    expect(prepayPreviewPct({ sell: ["voucher_1000", "voucher_5000"] })).toBe(15);
    expect(prepayPreviewPct({ sell: ["voucher_welcome", "voucher_5000"] })).toBe(50);
  });

  it("walks Admin's preview order, Welcome in Small's place first, and never hides a voucher on a bad order (MESITA-5158)", () => {
    const all = ["voucher_5000", "voucher_200", "voucher_1000", "voucher_welcome"];
    // Big first: Big leads.
    expect(previewVoucherOf({ sell: all, preview_order: ["voucher_5000", "voucher_1000", "voucher_200", "voucher_welcome"] })).toBe("voucher_5000");
    // Small before Welcome: Welcome is on sale, so Small is not; Welcome leads.
    expect(previewVoucherOf({ sell: all, preview_order: ["voucher_200", "voucher_welcome", "voucher_1000", "voucher_5000"] })).toBe("voucher_welcome");
    // Welcome used (not in sell): Small can lead.
    expect(previewVoucherOf({ sell: ["voucher_200", "voucher_1000"], preview_order: ["voucher_200", "voucher_welcome", "voucher_1000", "voucher_5000"] })).toBe("voucher_200");
    // Duplicated or partial order: known keys once, the rest appended in the fixed order.
    expect(previewOrder(["voucher_5000", "voucher_5000", "nope"])).toEqual(["voucher_5000", "voucher_welcome", "voucher_1000", "voucher_200"]);
    expect(previewVoucherOf({ sell: ["voucher_1000"], preview_order: ["voucher_5000"] })).toBe("voucher_1000");
    // No order sent (an older server): the fixed order.
    expect(previewVoucherOf({ sell: all, preview_order: null })).toBe("voucher_welcome");
  });

  it("skips Welcome once this guest used it: the server drops it from sell (MESITA-5145)", () => {
    // Per viewer: a used Welcome leaves `sell`, so Medium leads, then Small.
    expect(previewVoucherOf({ sell: ["voucher_200", "voucher_1000", "voucher_5000"] })).toBe("voucher_1000");
    expect(prepayPreviewPct({ sell: ["voucher_200", "voucher_1000", "voucher_5000"] })).toBe(15);
    expect(prepayPreviewPct({ sell: ["voucher_welcome", "voucher_200", "voucher_1000"] })).toBe(50);
    expect(prepayPreviewPct({ sell: ["voucher_200"] })).toBe(10);
  });

  it("shows every voucher at its catalog price, the preview's first, Big at MX$10,000", () => {
    expect(slides({ sell: ["voucher_200", "voucher_1000", "voucher_5000"] })).toEqual(["Prepay $1,000MX / +15% Bonus", "Prepay $100MX / +10% Bonus", "Prepay $10,000MX / +50% Bonus"]);
    expect(slides({ sell: ["voucher_5000"] })).toEqual(["Prepay $10,000MX / +50% Bonus"]);
    expect(slides({ sell: ["voucher_welcome", "voucher_200"] })).toEqual(["Prepay $100MX / +50% Bonus"]);
  });

  it("shows no voucher without a catalog line (no price from a key name)", () => {
    expect(slides({ sell: ["voucher_200"], catalog: {} })).toEqual([]);
  });

  it("shows no Prepay while vouchers are not on sale", () => {
    expect(slides({ sell: ["voucher_200"], vouchers_on_sale: false })).toEqual([]);
    expect(welcomeHidesSmall(["voucher_welcome"])).toBe(true);
    expect(welcomeHidesSmall(["voucher_200"])).toBe(false);
  });
});
