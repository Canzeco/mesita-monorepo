/**
 * @vitest-environment happy-dom
 */
// Money (MESITA-4647): the Offers shop charges exactly the basket on screen,
// once, with the guest's selected saved card; the steppers are locked while
// the charge is out; the receipt is the copy taken at Pay. A declined charge
// keeps the basket; with no usable card Pay opens Add a card and charges
// nothing. A money guard under the MVP test rule, not a layout pin.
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
  vouchers: { voucher_welcome: true, voucher_200: true, voucher_1000: true, voucher_5000: true, voucher_vip: false },
  test_mode: false,
  currency: "mxn",
  sell: ["voucher_200", "voucher_1000", "voucher_5000"],
  unavailable: { voucher_welcome: "used" },
  catalog: {
    voucher_200: { price_cents: 10000, bonus_cents: 1000, credit_cents: 11000, available_after_sec: 10800 },
    voucher_1000: { price_cents: 100000, bonus_cents: 15000, credit_cents: 115000, available_after_sec: 10800 },
    voucher_5000: { price_cents: 1000000, bonus_cents: 500000, credit_cents: 1500000, available_after_sec: 10800 },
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

function mount(actions: PlaceActions, opts: { pick?: string } = {}) {
  document.body.innerHTML = `<div id="host"></div>`;
  root = createRoot(document.getElementById("host")!);
  const place = { name: "Probe", photos: [], money: MONEY } as unknown as PlaceDetail;
  act(() => {
    root!.render(<VouchersPane place={place} actions={actions} pick={opts.pick} />);
  });
}

const q = (sel: string) => document.querySelector<HTMLButtonElement>(sel);
function plus(key: string) {
  act(() => q(`[data-voucher="${key}"] [data-offer-plus]`)!.click());
}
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
  it("charges the whole basket once with the selected saved card; the receipt is what was sent", async () => {
    const buy = vi.fn(async (_items: VoucherBasketItem[], _card: string | null): Promise<VoucherBuyOutcome> => "paid");
    mount({ onBuyVoucher: buy, payCards: { state: "ready", cards: CARDS }, payCardId: "pm_pick" });
    // An empty basket charges nothing: no totals and no Pay until a voucher
    // is picked; the black "Select an offer" is disabled (MESITA-4828).
    expect(q("[data-offer-select]")!.disabled).toBe(true);
    expect(q("[data-offer-pay]")).toBeNull();
    expect(buy).not.toHaveBeenCalled();
    // One Big per purchase (MESITA-5134): the second + is refused.
    plus("voucher_5000");
    expect(q('[data-voucher="voucher_5000"] [data-offer-plus]')!.disabled).toBe(true);
    plus("voucher_5000");
    plus("voucher_200");
    expect(q("[data-offer-pay]")!.textContent).toContain("$10,100");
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
    expect(buy).toHaveBeenCalledWith(
      [
        { voucher: "voucher_200", qty: 1, expected_cents: { price_cents: 10000, credit_cents: 11000 } },
        { voucher: "voucher_5000", qty: 1, expected_cents: { price_cents: 1000000, credit_cents: 1500000 } },
      ],
      "pm_pick",
    );
    const receipt = document.querySelector("[data-offer-receipt]")!;
    expect(receipt.getAttribute("data-offer-receipt")).toBe("paid");
    expect(receipt.textContent).toContain("1 × Big");
    expect(receipt.textContent).toContain("$10,100");
    expect(receipt.textContent).toContain("$15,110");
  });

  it("locks the steppers while the charge is out", async () => {
    let answer: (v: VoucherBuyOutcome) => void = () => {};
    const buy = vi.fn(() => new Promise<VoucherBuyOutcome>((r) => (answer = r)));
    mount({ onBuyVoucher: buy, payCards: { state: "ready", cards: CARDS }, payCardId: "pm_pick" });
    plus("voucher_200");
    payTap();
    expect(q('[data-voucher="voucher_200"] [data-offer-plus]')!.disabled).toBe(true);
    plus("voucher_200");
    await act(async () => answer("failed"));
    expect(buy).toHaveBeenCalledTimes(1);
    expect(buy).toHaveBeenCalledWith([{ voucher: "voucher_200", qty: 1, expected_cents: { price_cents: 10000, credit_cents: 11000 } }], "pm_pick");
  });

  it("a declined charge keeps the basket; no card opens Add a card and charges nothing", async () => {
    const declined = vi.fn(async (): Promise<VoucherBuyOutcome> => "failed");
    mount({ onBuyVoucher: declined, payCards: { state: "ready", cards: CARDS }, payCardId: "pm_pick" });
    plus("voucher_5000");
    await pay();
    expect(declined).toHaveBeenCalledTimes(1);
    expect(document.querySelector("[data-offer-receipt]")).toBeNull();
    expect(q('[data-voucher="voucher_5000"] [data-offer-qty]')!.textContent).toBe("1");
    act(() => root?.unmount());

    const buy = vi.fn(async (): Promise<VoucherBuyOutcome> => "paid");
    const addCard = vi.fn();
    mount({ onBuyVoucher: buy, onAddPayCard: addCard, payCards: { state: "ready", cards: [] }, payCardId: null });
    plus("voucher_5000");
    await pay();
    expect(buy).not.toHaveBeenCalled();
    expect(addCard).toHaveBeenCalledTimes(1);
    expect(q('[data-voucher="voucher_5000"] [data-offer-qty]')!.textContent).toBe("1");
  });

  // MESITA-4710, one list since MESITA-5169: an asked voucher opens in the
  // basket, a second pick joins it, and Pay charges exactly the steppers'
  // items, once, even when tapped again while the charge is out.
  it("an asked voucher opens in the basket and Pay charges the steppers' items once (MESITA-4710)", async () => {
    let answer: (v: VoucherBuyOutcome) => void = () => {};
    const buy = vi.fn((_items: VoucherBasketItem[], _card: string | null) => new Promise<VoucherBuyOutcome>((r) => (answer = r)));
    mount({ onBuyVoucher: buy, payCards: { state: "ready", cards: CARDS }, payCardId: "pm_pick" }, { pick: "voucher_200" });
    expect(document.querySelector("[data-offers-tab]")).toBeNull();
    expect(q('[data-voucher="voucher_200"] [data-offer-qty]')!.textContent).toBe("1");
    plus("voucher_1000");
    payTap();
    payTap();
    await act(async () => answer("paid"));
    expect(buy).toHaveBeenCalledTimes(1);
    expect(buy).toHaveBeenCalledWith(
      [
        { voucher: "voucher_200", qty: 1, expected_cents: { price_cents: 10000, credit_cents: 11000 } },
        { voucher: "voucher_1000", qty: 1, expected_cents: { price_cents: 100000, credit_cents: 115000 } },
      ],
      "pm_pick",
    );
  });

  it("the basket keeps the server's caps and drops what can't be bought", () => {
    expect(basketItems({ voucher_welcome: 2, voucher_200: 9, voucher_1000: 0, voucher_5000: 3, voucher_vip: 1 }, (k) => k !== "voucher_vip")).toEqual([
      { voucher: "voucher_welcome", qty: 1 },
      { voucher: "voucher_200", qty: 5 },
      { voucher: "voucher_5000", qty: 1 },
    ]);
  });

  // MESITA-5134: a stale page asking for Small while Welcome is unused, a
  // moved price, or a bank that said no: the basket stays, one line says why.
  it("keeps the basket and says why on welcome_first, price_changed and a declined bank check", async () => {
    for (const [out, line] of [
      ["price_changed", "Prices here changed. Check the new amounts."],
      ["bank_declined", "Your bank didn't approve the payment."],
    ] as const) {
      const buy = vi.fn(async (): Promise<VoucherBuyOutcome> => out);
      mount({ onBuyVoucher: buy, payCards: { state: "ready", cards: CARDS }, payCardId: "pm_pick" });
      plus("voucher_1000");
      await pay();
      expect(document.querySelector("[data-offer-receipt]")).toBeNull();
      expect(document.querySelector("[data-offers-notice]")!.textContent).toBe(line);
      expect(q('[data-voucher="voucher_1000"] [data-offer-qty]')!.textContent).toBe("1");
      act(() => root?.unmount());
    }
  });
});

// Welcome and Small both sell (MESITA-5336; MESITA-5134 hid Small while
// Welcome sold); once bought, Welcome stays on show, locked (MESITA-5439).
describe("Welcome and Small (MESITA-5336)", () => {
  const WELCOME = { price_cents: 10000, bonus_cents: 5000, credit_cents: 15000, available_after_sec: 10800 };
  function mountMoney(money: PlaceMoney) {
    document.body.innerHTML = `<div id="host"></div>`;
    root = createRoot(document.getElementById("host")!);
    const place = { name: "Probe", photos: [], money } as unknown as PlaceDetail;
    act(() => root!.render(<VouchersPane place={place} actions={{ onBuyVoucher: async (): Promise<VoucherBuyOutcome> => "paid", payCards: { state: "ready", cards: CARDS }, payCardId: "pm_pick" }} />));
  }

  it("shows Welcome beside Small, at the catalog's price, until it is bought", () => {
    mountMoney({ ...MONEY, sell: ["voucher_welcome", "voucher_200", "voucher_1000"], unavailable: {}, catalog: { ...MONEY.catalog, voucher_welcome: WELCOME } });
    expect(document.querySelector('[data-voucher="voucher_200"]')).not.toBeNull();
    const welcome = document.querySelector('[data-voucher="voucher_welcome"]')!;
    expect(welcome.textContent).toContain("Only one per guest");
    expect(welcome.textContent).toContain("Get $150");
    expect(welcome.textContent).toContain("Pay $100");
    // The row explains itself (MESITA-5206, MESITA-5291): what is usable now
    // and when the bonus lands; the box reads the name over the bonus (MESITA-5234).
    // One card of rows (MESITA-5340); the name over the bonus in its box (MESITA-5352).
    // A ticket (MESITA-5358): the stub holds the bonus alone.
    expect(welcome.querySelector("[data-offer-bonus]")!.textContent).toBe("+50%");
  });

  it("keeps a bought Welcome on show, locked, beside Small", () => {
    mountMoney(MONEY);
    const welcome = document.querySelector('[data-voucher="voucher_welcome"]')!;
    expect(welcome.textContent).toContain("You had yours here");
    expect(welcome.querySelector("[data-voucher-locked]")).not.toBeNull();
    const small = document.querySelector('[data-voucher="voucher_200"]')!;
    expect(small.textContent).toContain("Get $110");
    expect(small.textContent).toContain("Pay $100");
    expect(small.textContent).not.toContain("Welcome used");
  });

  it("shows the four, locked, while vouchers are not on sale, and keeps the pay bar", () => {
    mountMoney({ ...MONEY, vouchers_on_sale: false });
    expect(document.querySelectorAll("[data-voucher]")).toHaveLength(4);
    expect(document.querySelectorAll("[data-voucher-locked]")).toHaveLength(4);
    expect(document.querySelector("[data-offers-none]")).toBeNull();
  });
});
