// @vitest-environment happy-dom
// MESITA-5645 (money): "processing" is not bought. A voucher purchase the
// server answers "processing" for (the bank has not decided, or it is under
// review and was never paid) keeps its request_id, so the next tap replays
// the same purchase and never starts a second one; `voucher_paid` and the
// dropped offers wait for "succeeded".
import { act, useEffect } from "react";
import { createRoot, type Root } from "react-dom/client";
import { afterEach, beforeEach, describe, expect, it, vi } from "vitest";

const api = vi.hoisted(() => ({
  buy: vi.fn(),
  vouchers: vi.fn(),
  track: vi.fn(),
  drop: vi.fn(),
  toast: vi.fn(),
  bank: vi.fn(),
}));

vi.mock("next/navigation", () => ({ useRouter: () => ({ push: () => {}, replace: () => {}, back: () => {} }) }));
vi.mock("@/lib/supabase/browser", () => {
  const client = {};
  const get = () => client;
  return { useLazyBrowserSupabase: () => get, useBrowserSupabase: () => client };
});
vi.mock("@/lib/analytics/track", () => ({ trackEvent: (_c: unknown, e: string, p: unknown) => api.track(e, p) }));
vi.mock("@/lib/api/wallet", async (real) => ({
  ...(await real<typeof import("@/lib/api/wallet")>()),
  apiBuyVoucher: (_c: unknown, a: unknown) => api.buy(a),
  apiListVouchers: (_c: unknown, id: string) => api.vouchers(id),
}));
vi.mock("@/lib/api/tab", () => ({ runBankCheck: (s: unknown) => api.bank(s) }));
// card_not_found lists the cards again; the list is never what these tests read.
vi.mock("@/lib/api/cards", () => ({ apiListCards: () => new Promise(() => {}), brandLabel: (b: string) => b }));
vi.mock("@/lib/catalog-modes", () => ({ dropBoughtOffers: (place: string, keys: string[]) => api.drop(place, keys) }));
vi.mock("@/lib/added-card", () => ({ useAddCardModal: () => () => {} }));
vi.mock("@/lib/toast", () => ({ toast: Object.assign((line: string) => api.toast(line), { success: () => {} }) }));
// The file's other hook draws these; the buy never does.
vi.mock("@/components/consumer/MapsLeaveModal", () => ({ MapsLeaveModal: () => null, isGoogleMapsUrl: () => false }));
vi.mock("@/components/consumer/RemoveSavedDialog", () => ({ RemoveSavedDialog: () => null }));
vi.mock("@/components/consumer/PlaceSocialList", () => ({ PlaceSocialList: () => null }));

import type { VoucherBasketItem, VoucherBuyOutcome } from "@mesita/place-profile";
import { EFError } from "@/lib/api/_invoke";
import { BUY_REFUSAL } from "@/lib/api/wallet";
import { usePlaceVouchers } from "./member-place-actions";

(globalThis as { IS_REACT_ACT_ENVIRONMENT?: boolean }).IS_REACT_ACT_ENVIRONMENT = true;

const PLACE = "11111111-1111-4111-8111-111111111111";
const SMALL: VoucherBasketItem[] = [{ voucher: "voucher_200", qty: 1 }];
const MEDIUM: VoucherBasketItem[] = [{ voucher: "voucher_1000", qty: 1 }];
const step = (status: "succeeded" | "processing", earlier?: boolean) => ({
  purchase_id: "pu_1",
  card: { status, payment_intent_id: "pi_1" },
  ...(earlier ? { earlier } : {}),
});

type Buy = (items: VoucherBasketItem[], cardId: string | null) => Promise<VoucherBuyOutcome>;
let buy: Buy;
const paid = vi.fn();
function Harness({ onBuy }: { onBuy: (b: Buy) => void }) {
  const mine = usePlaceVouchers(PLACE, { onPaid: paid }).buy;
  useEffect(() => onBuy(mine), [onBuy, mine]);
  return null;
}
const keep = (b: Buy) => {
  buy = b;
};

let root: Root;
let host: HTMLElement;
beforeEach(async () => {
  for (const f of Object.values(api)) f.mockReset();
  paid.mockReset();
  api.vouchers.mockResolvedValue({ money: null });
  host = document.createElement("div");
  document.body.append(host);
  root = createRoot(host);
  await act(async () => root.render(<Harness onBuy={keep} />));
});
afterEach(() => {
  act(() => root.unmount());
  host.remove();
});

async function tap(items: VoucherBasketItem[], card = "pm_1"): Promise<VoucherBuyOutcome> {
  let out: VoucherBuyOutcome = "failed";
  await act(async () => {
    out = await buy(items, card);
  });
  return out;
}
const sentIds = () => api.buy.mock.calls.map(([a]) => (a as { request_id: string }).request_id);
const events = () => api.track.mock.calls.map(([e]) => e as string);

describe("the Offers checkout while a purchase is processing (MESITA-5645)", () => {
  it("keeps the request_id on processing: the next tap replays the same purchase, with no voucher_paid and no dropped offers", async () => {
    api.buy.mockResolvedValue(step("processing"));
    expect(await tap(SMALL)).toBe("processing");
    expect(await tap(SMALL)).toBe("processing");
    const [first, second] = sentIds();
    expect(first).toMatch(/^[0-9a-f-]{36}$/);
    expect(second).toBe(first);
    expect(events()).not.toContain("voucher_paid");
    expect(api.drop).not.toHaveBeenCalled();
  });

  it("two taps at once for the same basket and card send one request_id", async () => {
    api.buy.mockResolvedValue(step("processing"));
    let outs: VoucherBuyOutcome[] = [];
    await act(async () => {
      outs = await Promise.all([buy(SMALL, "pm_1"), buy(SMALL, "pm_1")]);
    });
    expect(outs).toEqual(["processing", "processing"]);
    expect(new Set(sentIds()).size).toBe(1);
    expect(events()).not.toContain("voucher_paid");
  });

  it("another basket paid in between does not free the undecided one: back on it, the same request_id is sent", async () => {
    api.buy.mockResolvedValueOnce(step("processing"));
    await tap(SMALL);
    api.buy.mockResolvedValueOnce(step("succeeded"));
    expect(await tap(MEDIUM)).toBe("paid");
    api.buy.mockResolvedValueOnce(step("processing"));
    await tap(SMALL);
    const [small, medium, again] = sentIds();
    expect(medium).not.toBe(small);
    expect(again).toBe(small);
    // Only the paid basket was counted and dropped.
    expect(api.track.mock.calls.filter(([e]) => e === "voucher_paid").map(([, p]) => (p as { items: VoucherBasketItem[] }).items)).toEqual([MEDIUM]);
    expect(api.drop.mock.calls).toEqual([[PLACE, ["voucher_1000"]]]);
  });

  it("records voucher_paid and drops the offers once, when the replay says succeeded; the tap after that is a new purchase", async () => {
    api.buy.mockResolvedValueOnce(step("processing"));
    await tap(SMALL);
    api.buy.mockResolvedValueOnce(step("succeeded"));
    expect(await tap(SMALL)).toBe("paid");
    expect(events().filter((e) => e === "voucher_paid")).toHaveLength(1);
    expect(api.drop.mock.calls).toEqual([[PLACE, ["voucher_200"]]]);
    api.buy.mockResolvedValueOnce(step("succeeded"));
    await tap(SMALL);
    const [first, replay, next] = sentIds();
    expect(replay).toBe(first);
    expect(next).not.toBe(first);
  });

  it("a paid purchase ends as before: voucher_paid, the offers dropped, onPaid, and a new request_id next time", async () => {
    api.buy.mockResolvedValue(step("succeeded"));
    expect(await tap(SMALL)).toBe("paid");
    expect(events()).toContain("voucher_paid");
    expect(api.drop).toHaveBeenCalledWith(PLACE, ["voucher_200"]);
    expect(paid).toHaveBeenCalledTimes(1);
    await tap(SMALL);
    const [first, second] = sentIds();
    expect(second).not.toBe(first);
  });

  it("an undecided purchase the server closed is let go: the next tap starts over; card_failed on its replay keeps the request_id", async () => {
    api.buy.mockResolvedValueOnce(step("processing"));
    await tap(SMALL);
    // The replay's card_failed is not a first try: the PaymentIntent exists.
    api.buy.mockRejectedValueOnce(new EFError("Couldn't charge the card", { fn: "consumer-voucher-buy", status: 502, code: "card_failed" }));
    expect(await tap(SMALL)).toBe("failed");
    api.buy.mockRejectedValueOnce(new EFError("That purchase was cancelled", { fn: "consumer-voucher-buy", status: 409, code: "closed" }));
    expect(await tap(SMALL)).toBe("failed");
    api.buy.mockResolvedValueOnce(step("succeeded"));
    await tap(SMALL);
    const [first, failed, closed, fresh] = sentIds();
    expect(failed).toBe(first);
    expect(closed).toBe(first);
    expect(fresh).not.toBe(first);
  });

  it("MESITA-5848: a 4xx other than closed on the replay keeps the request_id and says its line", async () => {
    api.buy.mockResolvedValueOnce(step("processing"));
    await tap(SMALL);
    // The card was removed, then the place was taken down, while the first purchase is still under review.
    api.buy.mockRejectedValueOnce(new EFError("That card is not saved on your account", { fn: "consumer-voucher-buy", status: 404, code: "card_not_found" }));
    expect(await tap(SMALL)).toBe("failed");
    api.buy.mockRejectedValueOnce(new EFError("This place can't sell vouchers", { fn: "consumer-voucher-buy", status: 404 }));
    expect(await tap(SMALL)).toBe("failed");
    api.buy.mockResolvedValueOnce(step("processing"));
    await tap(SMALL);
    const [first, ...rest] = sentIds();
    expect(rest).toEqual([first, first, first]);
    expect(api.toast).toHaveBeenCalledWith(BUY_REFUSAL.card_not_found);
    // Two server answers are not unknown outcomes: no "check Wallet" stop.
    expect(api.toast).not.toHaveBeenCalledWith(BUY_REFUSAL.unconfirmed);
  });

  it("MESITA-5848: a replay that reads succeeded says the earlier purchase went through; a fresh buy does not", async () => {
    api.buy.mockResolvedValueOnce(step("succeeded"));
    expect(await tap(MEDIUM)).toBe("paid");
    expect(api.toast).not.toHaveBeenCalledWith(BUY_REFUSAL.earlier_paid);
    api.buy.mockResolvedValueOnce(step("processing"));
    await tap(SMALL);
    api.buy.mockResolvedValueOnce(step("succeeded"));
    expect(await tap(SMALL)).toBe("paid");
    expect(api.toast).toHaveBeenCalledWith(BUY_REFUSAL.earlier_paid);
  });

  it("MESITA-5848: the server resumed the guest's open purchase after a reload: earlier, said so", async () => {
    api.buy.mockResolvedValueOnce(step("succeeded", true));
    expect(await tap(SMALL)).toBe("paid");
    expect(api.toast).toHaveBeenCalledWith(BUY_REFUSAL.earlier_paid);
  });

  it("MESITA-5906: a resumed purchase charged on another card names that card", async () => {
    api.buy.mockResolvedValueOnce({ ...step("succeeded", true), charged_card: { brand: "visa", last4: "4242" } });
    expect(await tap(SMALL)).toBe("paid");
    expect(api.toast).toHaveBeenCalledWith("Your earlier purchase went through on visa ending in 4242. Nothing new was charged.");
    expect(api.toast).not.toHaveBeenCalledWith(BUY_REFUSAL.earlier_paid);
  });
});
