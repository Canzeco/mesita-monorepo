// @vitest-environment happy-dom
// MESITA-5145, Prepay inside Pay Bill: the Payment view's one optional box.
// Money code (MVP test rule): the amounts it promises, that card pay is locked
// while a Prepay processes and unlocked by the server's end, that "Pay by card
// instead" cancels first, and that "shown" is counted once per bill.
import { act } from "react";
import { createRoot, type Root } from "react-dom/client";
import { afterEach, beforeEach, describe, expect, it, vi } from "vitest";

const api = vi.hoisted(() => ({
  buy: vi.fn(),
  status: vi.fn(),
  cancel: vi.fn(),
  vouchers: vi.fn(),
  cards: vi.fn(),
  bank: vi.fn(),
  track: vi.fn(),
}));

vi.mock("@/lib/supabase/browser", () => {
  const client = {};
  const get = () => client;
  return { useLazyBrowserSupabase: () => get };
});
vi.mock("@/lib/analytics/track", () => ({ trackEvent: (_c: unknown, e: string, p: unknown) => api.track(e, p) }));
vi.mock("@/lib/api/bill-offer", () => ({
  apiBuyBillPrepay: (_c: unknown, a: unknown) => api.buy(a),
  apiGetVoucherPurchase: (_c: unknown, id: string) => api.status(id),
  apiCancelVoucher: (_c: unknown, id: string) => api.cancel(id),
}));
vi.mock("@/lib/api/wallet", () => ({ apiListVouchers: (_c: unknown, id: string) => api.vouchers(id) }));
vi.mock("@/lib/api/cards", () => ({ apiListCards: () => api.cards(), isExpired: () => false }));
vi.mock("@/lib/api/tab", () => ({ runBankCheck: (s: unknown) => api.bank(s) }));

import type { GuestBill } from "@/lib/api/pay-bill";
import { EFError } from "@/lib/api/_invoke";
import { billOfferRequestId, openPrepays } from "@/lib/bill-offer";
import { useBillOffer } from "./BillOfferBox";

(globalThis as { IS_REACT_ACT_ENVIRONMENT?: boolean }).IS_REACT_ACT_ENVIRONMENT = true;

const CATALOG = {
  voucher_welcome: { price_cents: 10_000, bonus_cents: 5_000, credit_cents: 15_000, available_after_sec: 0, bonus_after_sec: 10_800 },
  voucher_200: { price_cents: 10_000, bonus_cents: 1_000, credit_cents: 11_000, available_after_sec: 0, bonus_after_sec: 10_800 },
  voucher_1000: { price_cents: 100_000, bonus_cents: 15_000, credit_cents: 115_000, available_after_sec: 0, bonus_after_sec: 10_800 },
  voucher_5000: { price_cents: 1_000_000, bonus_cents: 500_000, credit_cents: 1_500_000, available_after_sec: 0, bonus_after_sec: 10_800 },
};
const MONEY = { currency: "mxn", sell: ["voucher_200", "voucher_1000", "voucher_5000"], vouchers_on_sale: true, catalog: CATALOG };

let n = 0;
function bill(over: Partial<GuestBill> = {}, quote: Partial<NonNullable<GuestBill["quote"]>> = {}): GuestBill {
  return {
    id: over.id ?? `bill-${++n}`,
    state: "sent",
    version: 1,
    currency: "mxn",
    bill_cents: 50_000,
    tip_cents: 5_000,
    expires_at: "2099-01-01T00:00:00Z",
    attempt_id: null,
    tab_id: null,
    test_mode: true,
    place: { id: over.place?.id ?? `place-${n}`, name: "Probe", photo_url: null },
    quote: { credit_cents: 0, outside_bill_cents: 50_000, tip_cents: 5_000, outside_cents: 55_000, cashback_bps: 0, cashback_cents: 0, ...quote },
    ...over,
  };
}

function Harness({ b, refresh }: { b: GuestBill; refresh: () => Promise<void> }) {
  const s = useBillOffer(b, refresh);
  return (
    <div>
      <div data-box>{s.box}</div>
      <button type="button" data-pay className="bg-[#00D66F]" disabled={s.locked}>
        {s.label ?? "I paid"}
      </button>
    </div>
  );
}

let host: HTMLDivElement;
let root: Root;
const flush = async () => {
  await act(async () => {
    for (let i = 0; i < 5; i++) await Promise.resolve();
  });
};
async function mount(b: GuestBill, refresh = vi.fn(async () => {})) {
  await act(async () => root.render(<Harness b={b} refresh={refresh} />));
  await flush();
  return refresh;
}
const q = (sel: string) => host.querySelector(sel) as HTMLElement | null;
const click = async (sel: string) => {
  await act(async () => q(sel)!.click());
  await flush();
};

beforeEach(() => {
  vi.useFakeTimers({ toFake: ["setInterval", "clearInterval", "Date"] });
  vi.setSystemTime(new Date("2026-11-28T18:00:00Z"));
  for (const f of Object.values(api)) f.mockReset();
  api.vouchers.mockResolvedValue({ money: MONEY });
  api.cards.mockResolvedValue({ cards: [{ id: "pm_1" }] });
  host = document.createElement("div");
  document.body.appendChild(host);
  root = createRoot(host);
});
afterEach(() => {
  act(() => root.unmount());
  host.remove();
  vi.useRealTimers();
});

describe("the Pay Bill box (MESITA-5145)", () => {
  it("shows the skeleton first, then the amounts, with an outline Prepay and Pay the only fill", async () => {
    let release: (v: unknown) => void = () => {};
    api.vouchers.mockReturnValue(new Promise((r) => (release = r)));
    const b = bill();
    await mount(b);
    expect(q('[data-bill-offer="loading"]')).not.toBeNull();
    await act(async () => release({ money: MONEY }));
    await flush();
    const box = q('[data-bill-offer="offer"]')!;
    expect(box.textContent).toContain("Prepay $1,000.00MX here and pay this bill with it");
    expect(box.textContent).toContain("$500.00MX pays this bill");
    expect(box.textContent).toContain("$500.00MX + $150.00MX bonus stays at Probe for your next visit");
    const prepay = q("[data-bill-offer-prepay]")!;
    expect(prepay.className).toContain("border-[#00D66F]");
    expect(host.querySelectorAll('[class*="bg-[#00D66F] "], [class$="bg-[#00D66F]"]').length).toBe(1);
    expect(api.track).toHaveBeenCalledWith("pay_bill_offer_shown", { place_id: b.place.id, voucher: "voucher_1000", bill_id: b.id });
  });

  it("sends shown once per bill id, and Not now hides the box", async () => {
    const b = bill();
    await mount(b);
    await mount({ ...b, version: 2 });
    expect(api.track.mock.calls.filter((c) => c[0] === "pay_bill_offer_shown")).toHaveLength(1);
    await click("[data-bill-offer-not-now]");
    expect(q("[data-bill-offer]")).toBeNull();
    expect(api.track).toHaveBeenCalledWith("pay_bill_offer_dismissed", { place_id: b.place.id, voucher: "voucher_1000", bill_id: b.id });
  });

  it("shows no box when credit covers the bill", async () => {
    await mount(bill({}, { credit_cents: 50_000, outside_cents: 5_000 }));
    expect(q("[data-bill-offer]")).toBeNull();
  });

  it("buys with the bill's UUIDv5 and origin, locks Pay while processing, then re-quotes into Pay {tip}", async () => {
    const b = bill();
    api.buy.mockResolvedValue({ purchase_id: "pu_1", card: { status: "processing", payment_intent_id: "pi" } });
    const refresh = await mount(b);
    await click("[data-bill-offer-prepay]");
    expect(api.buy).toHaveBeenCalledWith(
      expect.objectContaining({ placeId: b.place.id, voucher: "voucher_1000", cardId: "pm_1", priceCents: 100_000, creditCents: 115_000, requestId: billOfferRequestId({ billId: b.id, voucher: "voucher_1000", cardId: "pm_1", attempt: 0 }) }),
    );
    expect(q("[data-pay]")!.hasAttribute("disabled")).toBe(true);
    expect(q("[data-pay]")!.textContent).toBe("Your Prepay is processing");
    expect(q('[data-bill-offer="processing"]')!.textContent).toContain("Confirming with your bank…");
    api.status.mockResolvedValue("paid");
    await act(async () => vi.advanceTimersByTime(5_000));
    await flush();
    expect(refresh).toHaveBeenCalled();
    // The server's re-quote: the credit paid the bill, only the tip is left.
    await mount({ ...b, version: 2, quote: { ...b.quote!, credit_cents: 50_000, outside_bill_cents: 0, outside_cents: 5_000 } }, refresh);
    expect(q('[data-bill-offer="bought"]')!.textContent).toBe("✓ Prepay bought · $500.00MX applied to this bill");
    expect(q("[data-pay]")!.textContent).toBe("Pay $50.00MX");
    expect(q("[data-pay]")!.hasAttribute("disabled")).toBe(false);
  });

  it("reads Confirm when nothing is left after the Prepay", async () => {
    const b = bill({ tip_cents: 0 }, { tip_cents: 0, outside_cents: 50_000 });
    api.buy.mockResolvedValue({ purchase_id: "pu_2", card: { status: "succeeded", payment_intent_id: "pi" } });
    api.status.mockResolvedValue("paid");
    await mount(b);
    await click("[data-bill-offer-prepay]");
    await mount({ ...b, version: 2, quote: { ...b.quote!, credit_cents: 50_000, outside_cents: 0 } });
    expect(q("[data-pay]")!.textContent).toBe("Confirm");
  });

  it("opens the bank check inline and keeps polling", async () => {
    const b = bill();
    api.buy.mockResolvedValue({ purchase_id: "pu_3", card: { status: "requires_action", payment_intent_id: "pi", client_secret: "s" } });
    api.bank.mockResolvedValue("done");
    api.status.mockResolvedValue("processing");
    await mount(b);
    await click("[data-bill-offer-prepay]");
    expect(api.bank).toHaveBeenCalledWith(expect.objectContaining({ client_secret: "s" }));
    expect(q("[data-pay]")!.hasAttribute("disabled")).toBe(true);
    api.status.mockResolvedValue("failed");
    await act(async () => vi.advanceTimersByTime(5_000));
    await flush();
    // A final failure re-enables card pay with its line.
    expect(q("[data-pay]")!.hasAttribute("disabled")).toBe(false);
    expect(q('[data-bill-offer="error"]')!.textContent).toBe("Your card was declined. Pay this bill by card.");
  });

  it("re-enables Pay on an expired purchase", async () => {
    api.buy.mockResolvedValue({ purchase_id: "pu_4", card: { status: "processing", payment_intent_id: "pi" } });
    await mount(bill());
    await click("[data-bill-offer-prepay]");
    api.status.mockResolvedValue("expired");
    await act(async () => vi.advanceTimersByTime(5_000));
    await flush();
    expect(q("[data-pay]")!.hasAttribute("disabled")).toBe(false);
    expect(q('[data-bill-offer="error"]')!.textContent).toBe("We couldn't confirm your Prepay. Pay by card; if it lands, it stays as credits.");
  });

  it("wakes Pay by card instead at 60 seconds and cancels before card pay opens", async () => {
    const b = bill();
    api.buy.mockResolvedValue({ purchase_id: "pu_5", card: { status: "processing", payment_intent_id: "pi" } });
    api.status.mockResolvedValue("processing");
    await mount(b);
    await click("[data-bill-offer-prepay]");
    expect(q("[data-bill-offer-card-instead]")!.hasAttribute("disabled")).toBe(true);
    await act(async () => vi.advanceTimersByTime(60_000));
    await flush();
    expect(q("[data-bill-offer-card-instead]")!.hasAttribute("disabled")).toBe(false);
    api.cancel.mockResolvedValue("cancelled");
    await click("[data-bill-offer-card-instead]");
    expect(api.cancel).toHaveBeenCalledWith("pu_5");
    expect(q("[data-pay]")!.hasAttribute("disabled")).toBe(false);
    expect(openPrepays.get(b.place.id)).toBeNull();
  });

  it("applies the credit when the cancel finds the Prepay went through", async () => {
    api.buy.mockResolvedValue({ purchase_id: "pu_6", card: { status: "processing", payment_intent_id: "pi" } });
    api.status.mockResolvedValue("processing");
    const refresh = await mount(bill());
    await click("[data-bill-offer-prepay]");
    await act(async () => vi.advanceTimersByTime(60_000));
    await flush();
    api.cancel.mockResolvedValue("credited");
    await click("[data-bill-offer-card-instead]");
    expect(refresh).toHaveBeenCalled();
    expect(q('[data-bill-offer="bought"]')!.textContent).toContain("Your Prepay went through; credits applied.");
  });

  it("says the written lines for the buy door's refusals", async () => {
    // place_cap with no larger voucher under 2x: the box hides with its line.
    api.buy.mockRejectedValue(new EFError("cap", { fn: "consumer-web-buy-voucher", code: "place_cap", status: 409 }));
    await mount(bill());
    await click("[data-bill-offer-prepay]");
    expect(q('[data-bill-offer="error"]')!.textContent).toBe("This place's Prepay limit is reached.");

    api.buy.mockRejectedValue(new EFError("price", { fn: "consumer-web-buy-voucher", code: "price_changed", status: 409, body: { lines: [{ price_cents: 120_000 }] } }));
    await mount(bill());
    await click("[data-bill-offer-prepay]");
    expect(host.textContent).toContain("The price changed: $1,200.00MX.");
  });

  it("keeps card pay locked for a resent bill while this place's Prepay runs", async () => {
    const placeId = "place-locked";
    openPrepays.set(placeId, { purchaseId: "pu_7", startedAt: Date.now(), voucher: "voucher_1000", partCents: 50_000 });
    await mount(bill({ id: "resent", place: { id: placeId, name: "Probe", photo_url: null } }));
    expect(q("[data-pay]")!.hasAttribute("disabled")).toBe(true);
    openPrepays.clear(placeId);
  });
});
