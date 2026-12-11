/**
 * @vitest-environment happy-dom
 */
// Money (MESITA-4647): the Offers shop charges exactly the row picked on
// screen, once, with the guest's selected saved card; the rows are locked
// while the charge is out; the receipt is the copy taken at Pay. A declined
// charge keeps the pick; with no usable card Pay opens Add a card and charges
// nothing. One row at a time, one of it (MESITA-5584); the server's basket
// and its caps are untouched. A money guard under the MVP test rule, not a
// layout pin.
import { act } from "react";
import { createRoot, type Root } from "react-dom/client";
import { afterEach, describe, expect, it, vi } from "vitest";

import type { PlaceActions, VoucherBasketItem, VoucherBuyOutcome } from "../../actions";
import type { PlaceDetail, PlaceMoney } from "../../place-detail";
import { basketItems, VouchersPane } from "./vouchers";

(globalThis as typeof globalThis & { IS_REACT_ACT_ENVIRONMENT?: boolean }).IS_REACT_ACT_ENVIRONMENT = true;

const MONEY: PlaceMoney = {
  charges_enabled: true,
  mesita_pay: true,
  vouchers: { voucher_welcome: false, voucher_200: true, voucher_1000: true, voucher_5000: true },
  test_mode: false,
  currency: "mxn",
  sell: ["voucher_200", "voucher_5000"],
  unavailable: {},
  catalog: {
    // MESITA-6667: Small MX$200 +10% and Big MX$2,000 +20% sell; Medium keeps
    // its line (the server still sends it) and has no row.
    voucher_200: { price_cents: 20000, bonus_cents: 2000, credit_cents: 22000, available_after_sec: 10800 },
    voucher_1000: { price_cents: 100000, bonus_cents: 20000, credit_cents: 120000, available_after_sec: 10800 },
    voucher_5000: { price_cents: 200000, bonus_cents: 40000, credit_cents: 240000, available_after_sec: 10800 },
  },
  balance: { available_cents: 0, pending_cents: 0, held_cents: 0, spendable_cents: 0 },
};

const CARDS = [
  { id: "pm_old", label: "Visa", last4: "1111", exp_month: 1, exp_year: 2099 },
  { id: "pm_pick", label: "Visa", last4: "4242", exp_month: 1, exp_year: 2099 },
];

let root: Root | null = null;

afterEach(() => {
  act(() => root?.unmount());
  root = null;
  document.body.innerHTML = "";
});

function mount(actions: PlaceActions, opts: { pick?: string; money?: PlaceMoney } = {}) {
  document.body.innerHTML = `<div id="host"></div>`;
  root = createRoot(document.getElementById("host")!);
  const place = { name: "Probe", photos: [], money: opts.money ?? MONEY } as unknown as PlaceDetail;
  act(() => {
    root!.render(<VouchersPane place={place} actions={actions} pick={opts.pick} />);
  });
}

const q = (sel: string) => document.querySelector<HTMLButtonElement>(sel);
/** Tap a row: it becomes the one picked row. */
function pick(key: string) {
  act(() => q(`[data-voucher="${key}"] [data-offer-pick]`)!.click());
}
const pickedKeys = () => [...document.querySelectorAll("[data-voucher][data-picked]")].map((el) => el.getAttribute("data-voucher"));
/** Pay, then the confirmation's Pay (MESITA-5354): nothing is charged before it. */
function payTap() {
  act(() => {
    q("[data-offer-pay]")!.click();
  });
  const confirm = q("[data-offer-confirm-pay]");
  if (confirm)
    act(() => {
      confirm.click();
    });
}
async function pay() {
  act(() => {
    q("[data-offer-pay]")!.click();
  });
  const confirm = q("[data-offer-confirm-pay]");
  await act(async () => {
    confirm?.click();
  });
}

describe("the Offers shop's charge (MESITA-4647)", () => {
  it("charges the one picked row once with the selected saved card; the receipt is what was sent", async () => {
    const buy = vi.fn(async (_items: VoucherBasketItem[], _card: string | null): Promise<VoucherBuyOutcome> => "paid");
    mount({ onBuyVoucher: buy, payCards: { state: "ready", cards: CARDS }, payCardId: "pm_pick" });
    // BIG IS PICKED ON OPEN (MESITA-6219, D7; Medium before MESITA-6667): the button is a real
    // "Pay MX$2,000" at once (MESITA-6429: the price only), and opening charges nothing.
    expect(pickedKeys()).toEqual(["voucher_5000"]);
    expect(q("[data-offer-select]")).toBeNull();
    expect(q("[data-offer-pay]")!.textContent).toBe("Pay MX$2,000");
    expect(buy).not.toHaveBeenCalled();
    // SINGLE SELECT (MESITA-5584): a second tap on the same row adds
    // nothing, and a tap on another row replaces the pick.
    pick("voucher_200");
    pick("voucher_200");
    expect(pickedKeys()).toEqual(["voucher_200"]);
    pick("voucher_5000");
    expect(pickedKeys()).toEqual(["voucher_5000"]);
    // The button names the picked card's price.
    expect(q("[data-offer-pay]")!.textContent).toBe("Pay MX$2,000");
    // CONFIRM FIRST (MESITA-5354): Pay opens the confirmation and charges
    // nothing; Cancel keeps the basket and charges nothing.
    act(() => {
      q("[data-offer-pay]")!.click();
    });
    expect(buy).not.toHaveBeenCalled();
    expect(document.querySelector("[data-offer-confirm-bonus]")!.textContent).toContain("lands in 3 hours");
    act(() => {
      [...document.querySelectorAll<HTMLButtonElement>("[data-offer-confirm] button")].find((b) => b.textContent === "Cancel")!.click();
    });
    expect(document.querySelector("[data-offer-confirm]")).toBeNull();
    expect(buy).not.toHaveBeenCalled();
    await pay();
    expect(buy).toHaveBeenCalledTimes(1);
    // Each line carries the price the guest saw (expected_cents).
    expect(buy).toHaveBeenCalledWith([{ voucher: "voucher_5000", qty: 1, expected_cents: { price_cents: 200000, credit_cents: 240000 } }], "pm_pick");
    const receipt = document.querySelector("[data-offer-receipt]")!;
    expect(receipt.getAttribute("data-offer-receipt")).toBe("paid");
    expect(receipt.textContent).toContain("1 × Big");
    expect(receipt.textContent).toContain("MX$2,000");
    expect(receipt.textContent).toContain("MX$2,400");
    expect(receipt.textContent).not.toContain("Small");
  });

  it("locks the rows while the charge is out", async () => {
    let answer: (v: VoucherBuyOutcome) => void = () => {};
    const buy = vi.fn(() => new Promise<VoucherBuyOutcome>((r) => (answer = r)));
    mount({ onBuyVoucher: buy, payCards: { state: "ready", cards: CARDS }, payCardId: "pm_pick" });
    pick("voucher_200");
    payTap();
    // No row can be picked while the card answers: the charge out is the
    // row on screen.
    expect(q('[data-voucher="voucher_5000"] [data-offer-pick]')!.disabled).toBe(true);
    pick("voucher_5000");
    expect(pickedKeys()).toEqual(["voucher_200"]);
    await act(async () => answer("failed"));
    expect(buy).toHaveBeenCalledTimes(1);
    expect(buy).toHaveBeenCalledWith([{ voucher: "voucher_200", qty: 1, expected_cents: { price_cents: 20000, credit_cents: 22000 } }], "pm_pick");
  });

  it("a declined charge keeps the pick; no card opens Add a card and charges nothing", async () => {
    const declined = vi.fn(async (): Promise<VoucherBuyOutcome> => "failed");
    mount({ onBuyVoucher: declined, payCards: { state: "ready", cards: CARDS }, payCardId: "pm_pick" });
    pick("voucher_5000");
    await pay();
    expect(declined).toHaveBeenCalledTimes(1);
    expect(document.querySelector("[data-offer-receipt]")).toBeNull();
    expect(pickedKeys()).toEqual(["voucher_5000"]);
    act(() => root?.unmount());

    const buy = vi.fn(async (): Promise<VoucherBuyOutcome> => "paid");
    const addCard = vi.fn();
    mount({ onBuyVoucher: buy, onAddPayCard: addCard, payCards: { state: "ready", cards: [] }, payCardId: null });
    pick("voucher_5000");
    await pay();
    expect(buy).not.toHaveBeenCalled();
    expect(addCard).toHaveBeenCalledTimes(1);
    expect(pickedKeys()).toEqual(["voucher_5000"]);
  });

  // MESITA-4710, one list since MESITA-5169: an asked voucher opens picked,
  // a tap on another row replaces it (MESITA-5584), and Pay charges exactly
  // the picked row, once, even when tapped again while the charge is out.
  it("an asked voucher opens picked and Pay charges the picked row once (MESITA-4710)", async () => {
    let answer: (v: VoucherBuyOutcome) => void = () => {};
    const buy = vi.fn((_items: VoucherBasketItem[], _card: string | null) => new Promise<VoucherBuyOutcome>((r) => (answer = r)));
    mount({ onBuyVoucher: buy, payCards: { state: "ready", cards: CARDS }, payCardId: "pm_pick" }, { pick: "voucher_200" });
    expect(document.querySelector("[data-offers-tab]")).toBeNull();
    expect(pickedKeys()).toEqual(["voucher_200"]);
    expect(q("[data-offer-pay]")!.textContent).toBe("Pay MX$200");
    pick("voucher_5000");
    expect(pickedKeys()).toEqual(["voucher_5000"]);
    payTap();
    payTap();
    await act(async () => answer("paid"));
    expect(buy).toHaveBeenCalledTimes(1);
    expect(buy).toHaveBeenCalledWith([{ voucher: "voucher_5000", qty: 1, expected_cents: { price_cents: 200000, credit_cents: 240000 } }], "pm_pick");
  });

  // B2 (MESITA-5584): a voucher that is off or sold out keeps
  // its row and can't be picked, so Pay never carries it.
  it("a voucher that can't be bought is on show and can't be picked", () => {
    const buy = vi.fn(async (): Promise<VoucherBuyOutcome> => "paid");
    mount({ onBuyVoucher: buy, payCards: { state: "ready", cards: CARDS }, payCardId: "pm_pick" }, { pick: "voucher_200", money: { ...MONEY, sell: ["voucher_5000"], unavailable: { voucher_200: "off" } } });
    expect(document.querySelectorAll("[data-voucher]")).toHaveLength(2);
    expect(q('[data-voucher="voucher_200"] [data-offer-pick]')).toBeNull();
    // MESITA-5719: the owner's switch reads "Not available".
    expect(q('[data-voucher="voucher_200"]')!.textContent).toContain("Not available");
    // An asked voucher that can't be bought is not picked; the one that can
    // is (MESITA-6219, D7).
    expect(pickedKeys()).toEqual(["voucher_5000"]);
    expect(q('[data-voucher="voucher_5000"] [data-offer-pick]')).not.toBeNull();
    act(() => root?.unmount());
    // Sold out: on show, no pick, and SOLD OUT GOES LAST (D6).
    mount({ onBuyVoucher: buy, payCards: { state: "ready", cards: CARDS }, payCardId: "pm_pick" }, { pick: "voucher_5000", money: { ...MONEY, stock: { voucher_5000: { state: "sold_out", max_qty: 0 } } } });
    expect(q('[data-voucher="voucher_5000"] [data-offer-pick]')).toBeNull();
    expect(q('[data-voucher="voucher_5000"]')!.textContent).toContain("Sold out");
    expect(pickedKeys()).toEqual(["voucher_200"]);
    const order = [...document.querySelectorAll("[data-voucher]")].map((e) => e.getAttribute("data-voucher"));
    expect(order).toEqual(["voucher_200", "voucher_5000"]);
    // A link asking for Medium (off sale, MESITA-6667) picks nothing of its own.
    act(() => root?.unmount());
    mount({ onBuyVoucher: buy, payCards: { state: "ready", cards: CARDS }, payCardId: "pm_pick" }, { pick: "voucher_1000", money: { ...MONEY, sell: ["voucher_200", "voucher_1000", "voucher_5000"] } });
    expect(q('[data-voucher="voucher_1000"]')).toBeNull();
    expect(pickedKeys()).toEqual(["voucher_5000"]);
  });

  // Genesis B4 (MESITA-5599): the amounts are the server's, in the one money
  // format; an answer with none draws no line and moves nothing else.
  it("says the place's credit in one line above the rows, and nothing when the read carries no amounts", () => {
    const line = () => q("[data-place-credit]")?.textContent ?? null;
    mount({}, { money: { ...MONEY, place_credit: { available_cents: 400000, limit_cents: 600000 } } });
    // WHOSE CREDIT (MESITA-6219, D5): the place's name, never "available".
    expect(line()).toBe("Probe has MX$4,000 left to sell");
    expect(q("[data-voucher-catalog]")!.previousElementSibling).toBe(q("[data-place-credit]"));
    act(() => root?.unmount());
    mount({}, { money: { ...MONEY, currency: "usd", place_credit: { available_cents: 12550, limit_cents: 300000 } } });
    expect(line()).toBe("Probe has US$125.50 left to sell");
    act(() => root?.unmount());
    // Sold out: the line reads zero, the notice and each row's word stay.
    mount({ onBuyVoucher: vi.fn(async (): Promise<VoucherBuyOutcome> => "paid") }, { money: { ...MONEY, vouchers_on_sale: false, vouchers_paused: "limit", place_credit: { available_cents: 0, limit_cents: 600000 } } });
    expect(line()).toBe("Probe has MX$0 left to sell");
    // Nothing can be bought: no pick, a solid grey "Select an offer" (D7).
    expect(q("[data-offer-select]")!.disabled).toBe(true);
    expect(q("[data-offer-pay]")).toBeNull();
    expect(q("[data-offers-notice]")!.textContent).toBe("This place has sold all its credit for now.");
    expect(q('[data-voucher="voucher_5000"]')!.textContent).toContain("Sold out");
    act(() => root?.unmount());
    for (const place_credit of [null, undefined, { available_cents: 0, limit_cents: 0 }]) {
      mount({}, { money: { ...MONEY, place_credit } });
      expect(line()).toBeNull();
      expect(document.querySelectorAll("[data-voucher]")).toHaveLength(2);
      expect(document.body.textContent).not.toContain("Few left");
      act(() => root?.unmount());
    }
  });

  // MESITA-5744 (Genesis B2 point 5): a place with no approved credit line
  // has sold nothing. Its two rows are locked with the place's word, never
  // "Sold out", with no sold-out notice and no credit line, even if an
  // older server sends every voucher's stock as sold out.
  it("a place with no credit line reads no Sold out anywhere", () => {
    const stock = { voucher_200: { state: "sold_out" as const, max_qty: 0 }, voucher_1000: { state: "sold_out" as const, max_qty: 0 }, voucher_5000: { state: "sold_out" as const, max_qty: 0 } };
    for (const s of [null, stock]) {
      mount({}, { money: { ...MONEY, vouchers_on_sale: false, vouchers_paused: "no_line", stock: s, place_credit: { available_cents: 0, limit_cents: 0 } } });
      expect(document.body.textContent).not.toContain("Sold out");
      expect(q("[data-offers-notice]")).toBeNull();
      expect(q("[data-place-credit]")).toBeNull();
      expect(document.querySelectorAll("[data-voucher]")).toHaveLength(2);
      expect(q('[data-voucher="voucher_5000"]')!.textContent).toContain("Not at this place yet");
      expect(q("[data-offer-pay]")).toBeNull();
      act(() => root?.unmount());
    }
  });

  it("the server's basket keeps its caps and drops what can't be bought", () => {
    // Welcome is never a basket line, even from a stale basket (MESITA-6212).
    expect(basketItems({ voucher_welcome: 2, voucher_200: 9, voucher_1000: 1, voucher_5000: 3 }, (k) => k !== "voucher_1000")).toEqual([
      { voucher: "voucher_200", qty: 5 },
      { voucher: "voucher_5000", qty: 1 },
    ]);
  });

  // MESITA-5134: a stale page asking for Small while Welcome is unused, a
  // moved price, or a bank that said no: the basket stays, one line says why.
  it("keeps the basket and says why on price_changed and a declined bank check", async () => {
    for (const [out, line] of [
      ["price_changed", "Prices here changed. Check the new amounts."],
      ["bank_declined", "Your bank didn't approve the payment."],
    ] as const) {
      const buy = vi.fn(async (_items: VoucherBasketItem[], _card: string | null): Promise<VoucherBuyOutcome> => out);
      mount({ onBuyVoucher: buy, payCards: { state: "ready", cards: CARDS }, payCardId: "pm_pick" });
      pick("voucher_200");
      await pay();
      // The request carries the price the guest saw, so the door can answer
      // 409 price_changed (MESITA-5134).
      expect(buy).toHaveBeenCalledWith([{ voucher: "voucher_200", qty: 1, expected_cents: { price_cents: 20000, credit_cents: 22000 } }], "pm_pick");
      expect(document.querySelector("[data-offer-receipt]")).toBeNull();
      expect(document.querySelector("[data-offers-notice]")!.textContent).toBe(line);
      expect(pickedKeys()).toEqual(["voucher_200"]);
      act(() => root?.unmount());
    }
  });
});

// WELCOME IS GONE (MESITA-6212): no row, even when the server still sells it.
describe("Welcome is gone (MESITA-6212)", () => {
  function mountMoney(money: PlaceMoney) {
    document.body.innerHTML = `<div id="host"></div>`;
    root = createRoot(document.getElementById("host")!);
    const place = { name: "Probe", photos: [], money } as unknown as PlaceDetail;
    act(() => root!.render(<VouchersPane place={place} actions={{ onBuyVoucher: async (): Promise<VoucherBuyOutcome> => "paid", payCards: { state: "ready", cards: CARDS }, payCardId: "pm_pick" }} />));
  }

  it("draws Small and Big only, even when the server sells Welcome or Medium (MESITA-6667)", () => {
    const WELCOME = { price_cents: 20000, bonus_cents: 10000, credit_cents: 30000, available_after_sec: 10800 };
    mountMoney({ ...MONEY, sell: ["voucher_welcome", "voucher_200", "voucher_1000"], catalog: { ...MONEY.catalog, voucher_welcome: WELCOME } });
    expect(document.querySelector('[data-voucher="voucher_welcome"]')).toBeNull();
    expect([...document.querySelectorAll("[data-voucher]")].map((e) => e.getAttribute("data-voucher")).sort()).toEqual(["voucher_200", "voucher_5000"]);
    expect(document.body.textContent).not.toContain("Only one per guest");
  });

  it("shows the two, locked, while vouchers are not on sale, and keeps the pay bar", () => {
    mountMoney({ ...MONEY, vouchers_on_sale: false });
    expect(document.querySelectorAll("[data-voucher]")).toHaveLength(2);
    expect(document.querySelectorAll("[data-voucher-locked]")).toHaveLength(2);
    expect(document.querySelector("[data-offers-none]")).toBeNull();
  });
});
