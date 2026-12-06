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
vi.mock("@/lib/api/wallet", async (actual) => ({
  ...(await actual<typeof import("@/lib/api/wallet")>()),
  apiListVouchers: (_c: unknown, id: string) => api.vouchers(id),
}));
vi.mock("@/lib/api/cards", () => ({ apiListCards: () => api.cards(), isExpired: () => false }));
vi.mock("@/lib/api/tab", () => ({ runBankCheck: (s: unknown) => api.bank(s) }));

import type { GuestBill } from "@/lib/api/pay-bill";
import { EFError } from "@/lib/api/_invoke";
import { billOfferRequestId, LIVE_SAFETY_POLL_MS, openPrepays, POLL_MS } from "@/lib/bill-offer";
import { LiveListenersContext } from "@/lib/realtime/RealtimeProvider";
import { LiveListeners } from "@/lib/realtime/live-channel";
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
// The guest's channel (MESITA-5803): null mounts with no provider, the flag
// off; a LiveListeners mounts inside one, joined when `live` is set.
let channel: LiveListeners | null = null;
async function mount(b: GuestBill, refresh = vi.fn(async () => {})) {
  const harness = <Harness b={b} refresh={refresh} />;
  await act(async () =>
    root.render(channel ? <LiveListenersContext.Provider value={channel}>{harness}</LiveListenersContext.Provider> : harness),
  );
  await flush();
  return refresh;
}
const hear = async (kind: string, id?: string, resync = false) => {
  await act(async () => channel!.emit({ kind, id, resync }));
  await flush();
};
const q = (sel: string) => host.querySelector(sel) as HTMLElement | null;
const click = async (sel: string) => {
  await act(async () => q(sel)!.click());
  await flush();
};

beforeEach(() => {
  channel = null;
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
    expect(box.textContent).toContain("Buy credits for MX$1,000 here and pay this bill with it");
    expect(box.textContent).toContain("MX$500 pays this bill");
    expect(box.textContent).toContain("MX$500 + MX$150 bonus stays at Probe for your next visit");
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
    expect(q("[data-pay]")!.textContent).toBe("Your credit purchase is processing");
    expect(q('[data-bill-offer="processing"]')!.textContent).toContain("Confirming with your bank…");
    api.status.mockResolvedValue("paid");
    await act(async () => vi.advanceTimersByTime(POLL_MS));
    await flush();
    expect(refresh).toHaveBeenCalled();
    // The server's re-quote: the credit paid the bill, only the tip is left.
    await mount({ ...b, version: 2, quote: { ...b.quote!, credit_cents: 50_000, outside_bill_cents: 0, outside_cents: 5_000 } }, refresh);
    expect(q('[data-bill-offer="bought"]')!.textContent).toBe("✓ Credits bought · MX$500 applied to this bill");
    expect(q("[data-pay]")!.textContent).toBe("Pay MX$50");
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
    await act(async () => vi.advanceTimersByTime(POLL_MS));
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
    await act(async () => vi.advanceTimersByTime(POLL_MS));
    await flush();
    expect(q("[data-pay]")!.hasAttribute("disabled")).toBe(false);
    expect(q('[data-bill-offer="error"]')!.textContent).toBe("We couldn't confirm your credit purchase. Pay by card; if it lands, it stays as credits.");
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
    expect(q('[data-bill-offer="bought"]')!.textContent).toContain("Your credit purchase went through; credits applied.");
  });

  it("says the written lines for the buy door's refusals", async () => {
    // place_cap with no larger voucher under 2x: the box hides with its line.
    api.buy.mockRejectedValue(new EFError("cap", { fn: "consumer-voucher-buy", code: "place_cap", status: 409 }));
    await mount(bill());
    await click("[data-bill-offer-prepay]");
    expect(q('[data-bill-offer="error"]')!.textContent).toBe("This place's credit limit is reached.");

    api.buy.mockRejectedValue(new EFError("price", { fn: "consumer-voucher-buy", code: "price_changed", status: 409, body: { lines: [{ price_cents: 120_000 }] } }));
    await mount(bill());
    await click("[data-bill-offer-prepay]");
    expect(host.textContent).toContain("The price changed: MX$1,200.");
  });

  it("MESITA-5993: a lost answer is sent again under the same request id, and is never a decline", async () => {
    api.buy
      .mockRejectedValueOnce(new EFError("network", { fn: "consumer-voucher-buy", code: null, status: null }))
      .mockResolvedValueOnce({ purchase_id: "pu_lost", card: { status: "processing", payment_intent_id: "pi" } });
    api.status.mockResolvedValue("processing");
    const b = bill();
    await mount(b);
    await click("[data-bill-offer-prepay]");
    // The replay waits BUY_REPLAY_WAIT_MS on the real clock.
    await act(async () => new Promise((r) => setTimeout(r, 2_100)));
    await flush();
    expect(api.buy).toHaveBeenCalledTimes(2);
    const [first, second] = api.buy.mock.calls.map((c) => (c[0] as { requestId: string }).requestId);
    expect(second).toBe(first);
    expect(q('[data-bill-offer="processing"]')).not.toBeNull();
    expect(host.textContent).not.toContain("Your card was declined");
    expect(q("[data-pay]")!.hasAttribute("disabled")).toBe(true);
    openPrepays.clear(b.place.id ?? "");
  });

  it("keeps card pay locked for a resent bill while this place's Prepay runs", async () => {
    const placeId = "place-locked";
    openPrepays.set(placeId, { purchaseId: "pu_7", startedAt: Date.now(), voucher: "voucher_1000", partCents: 50_000 });
    await mount(bill({ id: "resent", place: { id: placeId, name: "Probe", photo_url: null } }));
    expect(q("[data-pay]")!.hasAttribute("disabled")).toBe(true);
    openPrepays.clear(placeId);
  });
});

describe("the Prepay waits for the server's event (MESITA-5803)", () => {
  const processingBuy = (id: string) => api.buy.mockResolvedValue({ purchase_id: id, card: { status: "processing", payment_intent_id: "pi" } });

  beforeEach(() => {
    channel = new LiveListeners();
    channel.setLive(true);
  });

  it("asks nothing on the fast timer while the channel is joined, and reads once on its purchase's event", async () => {
    processingBuy("pu_live_1");
    const refresh = await mount(bill());
    await click("[data-bill-offer-prepay]");
    await act(async () => vi.advanceTimersByTime(LIVE_SAFETY_POLL_MS - 1));
    await flush();
    expect(api.status).not.toHaveBeenCalled();
    expect(q("[data-pay]")!.hasAttribute("disabled")).toBe(true);

    api.status.mockResolvedValue("paid");
    await hear("purchase", "pu_live_1");
    expect(api.status).toHaveBeenCalledTimes(1);
    expect(api.status).toHaveBeenCalledWith("pu_live_1");
    expect(refresh).toHaveBeenCalledTimes(1);
    expect(q('[data-bill-offer="bought"]')).not.toBeNull();
  });

  it("ignores another purchase's event", async () => {
    processingBuy("pu_live_2");
    await mount(bill());
    await click("[data-bill-offer-prepay]");
    await hear("purchase", "pu_other");
    await hear("balance", "pu_live_2");
    expect(api.status).not.toHaveBeenCalled();
  });

  it("never shows a purchase under review as bought, with or without the event (money)", async () => {
    processingBuy("pu_review");
    // The server reads a purchase under review as processing (MESITA-5645).
    api.status.mockResolvedValue("processing");
    const refresh = await mount(bill());
    await click("[data-bill-offer-prepay]");
    await hear("purchase", "pu_review");
    expect(api.status).toHaveBeenCalledTimes(1);
    expect(q('[data-bill-offer="bought"]')).toBeNull();
    expect(q('[data-bill-offer="processing"]')).not.toBeNull();
    expect(q("[data-pay]")!.hasAttribute("disabled")).toBe(true);
    expect(refresh).not.toHaveBeenCalled();

    // Without the event: the fallback poll (channel away) reads the same.
    await act(async () => channel!.setLive(false));
    await flush();
    await act(async () => vi.advanceTimersByTime(POLL_MS * 3));
    await flush();
    expect(api.status.mock.calls.length).toBeGreaterThanOrEqual(3);
    expect(q('[data-bill-offer="bought"]')).toBeNull();
    expect(q("[data-pay]")!.hasAttribute("disabled")).toBe(true);
    expect(refresh).not.toHaveBeenCalled();
  });

  it("ends a Prepay once when events and reads race (concurrent)", async () => {
    processingBuy("pu_race");
    let answer: (s: string) => void = () => {};
    api.status.mockImplementation(() => new Promise((r) => (answer = r)));
    const refresh = await mount(bill());
    await click("[data-bill-offer-prepay]");
    // Three events at once (the voucher, its bonus, the status): one read out,
    // one more asked after it, never three at a time.
    await hear("purchase", "pu_race");
    await hear("purchase", "pu_race");
    await hear("purchase", "pu_race", true);
    expect(api.status).toHaveBeenCalledTimes(1);
    api.status.mockResolvedValue("paid");
    await act(async () => answer("paid"));
    await flush();
    expect(api.status.mock.calls.length).toBeLessThanOrEqual(2);
    expect(refresh).toHaveBeenCalledTimes(1);
    expect(q('[data-bill-offer="bought"]')).not.toBeNull();
  });

  it("reads an event that beat the buy's answer as soon as the purchase id is known", async () => {
    let answerBuy: (v: unknown) => void = () => {};
    api.buy.mockReturnValue(new Promise((r) => (answerBuy = r)));
    api.status.mockResolvedValue("paid");
    const refresh = await mount(bill());
    await click("[data-bill-offer-prepay]");
    await hear("purchase", "pu_early");
    expect(api.status).not.toHaveBeenCalled();
    await act(async () => answerBuy({ purchase_id: "pu_early", card: { status: "processing", payment_intent_id: "pi" } }));
    await flush();
    expect(api.status).toHaveBeenCalledWith("pu_early");
    expect(refresh).toHaveBeenCalledTimes(1);
  });

  it("polls every POLL_MS only while the socket is away, as with the flag off", async () => {
    processingBuy("pu_away");
    api.status.mockResolvedValue("processing");
    await mount(bill());
    await click("[data-bill-offer-prepay]");
    await act(async () => channel!.setLive(false));
    await flush();
    await act(async () => vi.advanceTimersByTime(POLL_MS - 1));
    expect(api.status).not.toHaveBeenCalled();
    await act(async () => vi.advanceTimersByTime(1));
    await flush();
    expect(api.status).toHaveBeenCalledTimes(1);
    // Back: one read for what may have been missed, then only the slow
    // safety read.
    await act(async () => channel!.setLive(true));
    await flush();
    expect(api.status).toHaveBeenCalledTimes(2);
    await act(async () => vi.advanceTimersByTime(LIVE_SAFETY_POLL_MS - 1));
    await flush();
    expect(api.status).toHaveBeenCalledTimes(2);
  });

  it("still reads every LIVE_SAFETY_POLL_MS while joined, so a lost event never strands a Prepay (MESITA-5891)", async () => {
    processingBuy("pu_silent");
    api.status.mockResolvedValue("paid");
    const refresh = await mount(bill());
    await click("[data-bill-offer-prepay]");
    // Joined, and the event never comes (no realtime.messages partition).
    await act(async () => vi.advanceTimersByTime(LIVE_SAFETY_POLL_MS));
    await flush();
    expect(api.status).toHaveBeenCalledWith("pu_silent");
    expect(refresh).toHaveBeenCalledTimes(1);
    expect(q('[data-bill-offer="bought"]')).not.toBeNull();
  });
});
