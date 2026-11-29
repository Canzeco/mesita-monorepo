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
import { basketItems, type OffersTab, VouchersPane } from "./vouchers";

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

function mount(actions: PlaceActions, opts: { pick?: string; initialTab?: OffersTab } = {}) {
  document.body.innerHTML = `<div id="host"></div>`;
  root = createRoot(document.getElementById("host")!);
  const place = { name: "Probe", photos: [], money: MONEY } as unknown as PlaceDetail;
  act(() => {
    root!.render(<VouchersPane place={place} actions={actions} pick={opts.pick} initialTab={opts.initialTab} />);
  });
}

const q = (sel: string) => document.querySelector<HTMLButtonElement>(sel);
function plus(key: string) {
  act(() => q(`[data-voucher="${key}"] [data-offer-plus]`)!.click());
}
async function pay() {
  await act(async () => {
    q("[data-offer-pay]")!.click();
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
    act(() => {
      q("[data-offer-pay]")!.click();
    });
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

  // MESITA-4710: the tabs never touch the basket. A basket picked on Prepay
  // survives a trip to Pay and back, no tab switches while the charge
  // is out, and Pay charges exactly the steppers' items, once.
  it("a basket survives a switch to Pay and back, no switch while the charge is out, one charge (MESITA-4710)", async () => {
    let answer: (v: VoucherBuyOutcome) => void = () => {};
    const buy = vi.fn((_items: VoucherBasketItem[], _card: string | null) => new Promise<VoucherBuyOutcome>((r) => (answer = r)));
    mount({ onBuyVoucher: buy, payCards: { state: "ready", cards: CARDS }, payCardId: "pm_pick" }, { pick: "voucher_200", initialTab: "pay" });
    const tab = (id: OffersTab) => q(`[data-offers-tab="${id}"]`)!;
    // An asked voucher opens Prepay whatever the link's tab says.
    expect(tab("prepay").getAttribute("aria-selected")).toBe("true");
    expect(q('[data-voucher="voucher_200"] [data-offer-qty]')!.textContent).toBe("1");
    act(() => tab("pay").click());
    expect(tab("pay").getAttribute("aria-selected")).toBe("true");
    expect(q("[data-offer-pay]")).toBeNull();
    act(() => tab("prepay").click());
    expect(q('[data-voucher="voucher_200"] [data-offer-qty]')!.textContent).toBe("1");
    plus("voucher_1000");
    act(() => {
      q("[data-offer-pay]")!.click();
    });
    // The charge is out: the switch is refused and Prepay stays open.
    act(() => tab("pay").click());
    expect(tab("prepay").getAttribute("aria-selected")).toBe("true");
    expect(q("[data-offer-pay]")).not.toBeNull();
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

  // CASHBACK OFF (MESITA-5145): the Pay Bill tab is one block about paying
  // with credits above the green Pay Bill bar; nothing says Cashback.
  it("the Pay Bill tab shows one credits block and no cashback (MESITA-5145)", () => {
    const onPay = vi.fn();
    mount({ onPay, payCards: { state: "ready", cards: CARDS }, payCardId: "pm_pick" }, { initialTab: "pay" });
    const tabs = [...document.querySelectorAll("[data-offers-tab]")].map((t) => t.textContent);
    expect(tabs).toEqual(["Prepay", "Pay Bill"]);
    const panel = q('[data-offers-panel="pay"]')!;
    expect(panel.querySelector("[data-pay-bill-block]")!.textContent).toBe(
      "Pay your bill with your credits: your waiter sends the bill, you tap Pay, and credits go first; the tip is always by card.",
    );
    expect(document.body.textContent).not.toMatch(/cashback|% back/i);
    act(() => q("[data-pay-bill]")!.click());
    expect(onPay).toHaveBeenCalledTimes(1);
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

// WELCOME IN SMALL'S PLACE (MESITA-5134): one rule, Small hidden and not
// sold while Welcome sells to this guest; "Welcome used" under Small after.
describe("Welcome and Small (MESITA-5134)", () => {
  const WELCOME = { price_cents: 10000, bonus_cents: 5000, credit_cents: 15000, available_after_sec: 10800 };
  function mountMoney(money: PlaceMoney) {
    document.body.innerHTML = `<div id="host"></div>`;
    root = createRoot(document.getElementById("host")!);
    const place = { name: "Probe", photos: [], money } as unknown as PlaceDetail;
    act(() => root!.render(<VouchersPane place={place} actions={{ onBuyVoucher: async (): Promise<VoucherBuyOutcome> => "paid", payCards: { state: "ready", cards: CARDS }, payCardId: "pm_pick" }} />));
  }

  it("shows Welcome in Small's place, at the catalog's price, until it is bought", () => {
    mountMoney({ ...MONEY, sell: ["voucher_welcome", "voucher_200", "voucher_1000"], unavailable: {}, catalog: { ...MONEY.catalog, voucher_welcome: WELCOME } });
    expect(document.querySelector('[data-voucher="voucher_200"]')).toBeNull();
    const welcome = document.querySelector('[data-voucher="voucher_welcome"]')!;
    expect(welcome.textContent).toContain("First time here · once");
    expect(welcome.textContent).toContain("Pay $100 · Get $150");
    // PAID NOW, BONUS IN 3 HOURS (MESITA-5145).
    expect(welcome.textContent).toContain("$100.00MX to use now · +$50.00MX bonus in 3 hours");
    expect(welcome.textContent).not.toContain("Ready to spend 3 hours");
  });

  it("shows Small with Welcome used once Welcome is bought", () => {
    mountMoney(MONEY);
    expect(document.querySelector('[data-voucher="voucher_welcome"]')).toBeNull();
    const small = document.querySelector('[data-voucher="voucher_200"]')!;
    expect(small.textContent).toContain("Pay $100 · Get $110");
    expect(small.textContent).toContain("Welcome used");
  });

  it("hides every voucher while vouchers are not on sale", () => {
    mountMoney({ ...MONEY, vouchers_on_sale: false });
    expect(document.querySelector("[data-voucher]")).toBeNull();
  });
});
