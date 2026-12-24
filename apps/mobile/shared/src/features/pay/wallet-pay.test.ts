import { EdgeError } from "@/lib/edge";

import type { ExpressSetup, ExpressStep } from "./voucher-api";
import { buyAttemptKey } from "./buy-attempt";
import { payWithWallet, phoneWallet, type SheetEnd, sheetFailure, walletAmountText } from "./wallet-pay";

// MESITA-5842: Apple Pay / Google Pay on the buy screen. Money path: the
// sheet confirms the server's PaymentIntent for the server's amount, the
// settle replays the same request id, and a refusal (place_cap …) shows no
// sheet at all. MESITA-5929: a lost settle after a confirmed sheet waits on
// the purchase, a sheet that breaks releases the PaymentIntent and its hold,
// and only a real card decline reads "declined".

const placeCap = () =>
  new EdgeError({ fn: "consumer-voucher-buy", kind: "refusal", retry: "after-fix", code: "place_cap", status: 409, message: "", body: {}, requestId: null });

const yes: ExpressSetup = { available: true, wallets: ["apple_pay", "google_pay"], country: "MX", currency: "mxn", label: "Mesita · Big" };

describe("phoneWallet", () => {
  test("no merchant id: Apple Pay is never offered", () => {
    expect(phoneWallet({ os: "ios", appleMerchantId: null, deviceReady: true, setup: yes })).toBeNull();
    expect(phoneWallet({ os: "ios", appleMerchantId: "merchant.ai.mesita", deviceReady: true, setup: yes })).toBe("apple_pay");
  });

  test("a phone with no wallet, or the switch off in Admin › Offers, keeps the saved card only", () => {
    expect(phoneWallet({ os: "android", appleMerchantId: null, deviceReady: false, setup: yes })).toBeNull();
    expect(phoneWallet({ os: "android", appleMerchantId: null, deviceReady: true, setup: { available: false, code: "disabled" } })).toBeNull();
    expect(phoneWallet({ os: "android", appleMerchantId: null, deviceReady: true, setup: null })).toBeNull();
    expect(phoneWallet({ os: "android", appleMerchantId: null, deviceReady: true, setup: { ...yes, wallets: ["apple_pay"] } })).toBeNull();
    expect(phoneWallet({ os: "android", appleMerchantId: null, deviceReady: true, setup: yes })).toBe("google_pay");
    expect(phoneWallet({ os: "web", appleMerchantId: "m", deviceReady: true, setup: yes })).toBeNull();
  });
});

test("Apple Pay's amount text is Stripe's amount in the currency's units", () => {
  expect(walletAmountText(115000, "mxn")).toBe("1150.00");
  expect(walletAmountText(5, "usd")).toBe("0.05");
  expect(walletAmountText(1150, "jpy")).toBe("1150");
});

test("a wallet purchase never shares a saved card's request id", () => {
  const base = { guestId: "g1", placeId: "p", voucher: "voucher_1000", qty: 1, priceCents: 100000 };
  expect(buyAttemptKey({ ...base, cardId: "wallet:apple_pay" })).not.toBe(buyAttemptKey({ ...base, cardId: "pm_1" }));
});

const open = (amount: number): ExpressStep => ({
  status: "requires_payment_method",
  payment_intent_id: "pi_1",
  client_secret: "pi_1_secret",
  stripe_account: "acct_1",
  publishable_key: "pk_test",
  amount_cents: amount,
  error: null,
});

const serverError = () =>
  new EdgeError({ fn: "consumer-voucher-buy", kind: "server", retry: "reconcile-first", code: "http_503", status: 503, message: "", body: {}, requestId: null });
const lost = () =>
  new EdgeError({ fn: "consumer-voucher-buy", kind: "network", retry: "reconcile-first", code: "network", status: null, message: "", body: {}, requestId: null });

const cancelled = async (): Promise<"cancelled"> => "cancelled";

describe("payWithWallet", () => {
  test("the sheet confirms the server's PaymentIntent for the server's amount, then the same request id settles it", async () => {
    const sent: string[] = [];
    const steps: ExpressStep[] = [open(115000), { ...open(115000), status: "succeeded" }];
    const sheet = jest.fn(async (): Promise<SheetEnd> => ({ end: "confirmed" }));
    const cancel = jest.fn(cancelled);
    const end = await payWithWallet({
      open: async () => {
        sent.push("req-1");
        return { purchaseId: "buy-1", step: steps.shift()!, earlier: false };
      },
      sheet,
      cancel,
    });
    expect(end).toEqual({ end: "paid", purchaseId: "buy-1", earlier: false });
    expect(sheet).toHaveBeenCalledTimes(1);
    expect(sheet.mock.calls[0]).toEqual([expect.objectContaining({ amount_cents: 115000, client_secret: "pi_1_secret", stripe_account: "acct_1" })]);
    expect(sent).toEqual(["req-1", "req-1"]);
    expect(cancel).not.toHaveBeenCalled();
  });

  test("a voucher above the place's available credit is refused by the server: no sheet, the refusal is the screen's", async () => {
    const sheet = jest.fn(async (): Promise<SheetEnd> => ({ end: "confirmed" }));
    await expect(
      payWithWallet({
        open: async () => {
          throw placeCap();
        },
        sheet,
        cancel: cancelled,
      }),
    ).rejects.toMatchObject({ code: "place_cap" });
    expect(sheet).not.toHaveBeenCalled();
  });

  test("closing the sheet charges nothing, settles nothing and releases the hold", async () => {
    const opened = jest.fn(async () => ({ purchaseId: "buy-1", step: open(115000), earlier: false }));
    const cancel = jest.fn(cancelled);
    const end = await payWithWallet({ open: opened, sheet: async () => ({ end: "cancelled" }), cancel });
    expect(end).toEqual({ end: "cancelled", purchaseId: "buy-1", released: true });
    expect(opened).toHaveBeenCalledTimes(1);
    expect(cancel).toHaveBeenCalledWith("buy-1");
  });

  test("a declined wallet card, from the sheet or the settle, is declined and released", async () => {
    expect(
      await payWithWallet({ open: async () => ({ purchaseId: "b", step: open(1), earlier: false }), sheet: async () => ({ end: "failed", decline: true, code: "Failed" }), cancel: cancelled }),
    ).toEqual({ end: "declined", purchaseId: "b", released: true });
    const steps = [open(1), open(1)];
    expect(await payWithWallet({ open: async () => ({ purchaseId: "b", step: steps.shift()!, earlier: false }), sheet: async () => ({ end: "confirmed" }), cancel: cancelled })).toEqual({
      end: "declined",
      purchaseId: "b",
      released: true,
    });
  });

  test("a configuration error is the generic failure, never declined", async () => {
    expect(await payWithWallet({ open: async () => ({ purchaseId: "b", step: open(1), earlier: false }), sheet: async () => ({ end: "failed", decline: false, code: "Failed" }), cancel: cancelled })).toEqual({
      end: "failed",
      purchaseId: "b",
      released: true,
    });
  });

  test("a bank still deciding is read, not bought; an earlier purchase stays earlier", async () => {
    expect(await payWithWallet({ open: async () => ({ purchaseId: "b", step: { ...open(1), status: "processing" }, earlier: true }), sheet: jest.fn(), cancel: cancelled })).toEqual({
      end: "waiting",
      purchaseId: "b",
      earlier: true,
    });
    const steps = [open(1), { ...open(1), status: "requires_action" }];
    expect(await payWithWallet({ open: async () => ({ purchaseId: "b", step: steps.shift()!, earlier: false }), sheet: async () => ({ end: "confirmed" }), cancel: cancelled })).toEqual({
      end: "waiting",
      purchaseId: "b",
      earlier: false,
    });
  });

  test("a settle lost on the network or answered 5xx after a confirmed sheet waits on the purchase, never 'failed', never cancels", async () => {
    for (const settleError of [lost(), serverError()]) {
      let calls = 0;
      const cancel = jest.fn(cancelled);
      const end = await payWithWallet({
        open: async () => {
          calls += 1;
          if (calls === 2) throw settleError;
          return { purchaseId: "buy-1", step: open(115000), earlier: false };
        },
        sheet: async () => ({ end: "confirmed" }),
        cancel,
      });
      expect(end).toEqual({ end: "waiting", purchaseId: "buy-1", earlier: false });
      // The guest may be charged: the PaymentIntent is never cancelled here.
      expect(cancel).not.toHaveBeenCalled();
    }
  });

  test("a sheet that throws leaves no open PaymentIntent: the purchase is cancelled and released", async () => {
    const cancel = jest.fn(cancelled);
    const end = await payWithWallet({
      open: async () => ({ purchaseId: "buy-1", step: open(115000), earlier: false }),
      sheet: async () => {
        throw new Error("Stripe has not been initialized");
      },
      cancel,
    });
    expect(end).toEqual({ end: "failed", purchaseId: "buy-1", released: true });
    expect(cancel).toHaveBeenCalledWith("buy-1");
  });

  test("a purchase that went through while its sheet ended is paid, as an earlier one", async () => {
    const end = await payWithWallet({
      open: async () => ({ purchaseId: "buy-1", step: open(1), earlier: false }),
      sheet: async () => {
        throw new Error("sheet");
      },
      cancel: async () => "credited",
    });
    expect(end).toEqual({ end: "paid", purchaseId: "buy-1", earlier: true });
  });

  test("a cancel with no answer keeps the purchase open (not released)", async () => {
    const end = await payWithWallet({
      open: async () => ({ purchaseId: "buy-1", step: open(1), earlier: false }),
      sheet: async () => ({ end: "cancelled" }),
      cancel: async () => {
        throw lost();
      },
    });
    expect(end).toEqual({ end: "cancelled", purchaseId: "buy-1", released: false });
  });

  // A stand-in for wallet_open_purchase's per-place lock and the place_cap
  // hold: one slot left, held by an opened PaymentIntent until it is settled
  // or cancelled.
  function placeServer() {
    let room = 1;
    let gate: () => void = () => undefined;
    const lock = new Promise<void>((r) => (gate = r));
    const opened = new Set<string>();
    const open_ = async (guest: string, settle: () => ExpressStep) => {
      await lock;
      // The settle: the same request id reads the guest's own PaymentIntent.
      if (opened.has(guest)) return { purchaseId: `buy-${guest}`, step: settle(), earlier: false };
      if (room <= 0) throw placeCap();
      room -= 1;
      opened.add(guest);
      return { purchaseId: `buy-${guest}`, step: open(115000), earlier: false };
    };
    const cancel = async (purchaseId: string): Promise<"cancelled"> => {
      const guest = purchaseId.replace("buy-", "");
      if (opened.delete(guest)) room += 1;
      return "cancelled";
    };
    return { open: open_, cancel, release: () => gate(), room: () => room, holds: () => opened.size };
  }

  test("two guests' wallets at once for the last slot: the server opens one, the other is refused before any sheet", async () => {
    const server = placeServer();
    const sheets: string[] = [];
    const tap = (guest: string) =>
      payWithWallet({
        open: () => server.open(guest, () => ({ ...open(115000), status: "succeeded" })),
        sheet: async () => {
          sheets.push(guest);
          return { end: "confirmed" };
        },
        cancel: server.cancel,
      });
    const both = Promise.allSettled([tap("a"), tap("b")]);
    server.release();
    const [a, b] = await both;
    expect(a).toEqual({ status: "fulfilled", value: { end: "paid", purchaseId: "buy-a", earlier: false } });
    expect(b).toMatchObject({ status: "rejected", reason: { code: "place_cap" } });
    expect(server.room()).toBe(0);
    expect(sheets).toEqual(["a"]);
  });

  test("two guests at once for the last slot, the winner's sheet breaks: its hold is released and the other guest buys at once", async () => {
    const server = placeServer();
    const succeeded = () => ({ ...open(115000), status: "succeeded" });
    const a = payWithWallet({
      open: () => server.open("a", succeeded),
      sheet: async () => {
        throw new Error("merchant id mismatch");
      },
      cancel: server.cancel,
    });
    const b = payWithWallet({ open: () => server.open("b", succeeded), sheet: async () => ({ end: "confirmed" }), cancel: server.cancel });
    const both = Promise.allSettled([a, b]);
    server.release();
    const [endA, endB] = await both;
    expect(endA).toEqual({ status: "fulfilled", value: { end: "failed", purchaseId: "buy-a", released: true } });
    expect(endB).toMatchObject({ status: "rejected", reason: { code: "place_cap" } });
    // Nothing stranded: the slot is free again, no PaymentIntent left open.
    expect(server.room()).toBe(1);
    expect(server.holds()).toBe(0);
    expect(await payWithWallet({ open: () => server.open("b", succeeded), sheet: async () => ({ end: "confirmed" }), cancel: server.cancel })).toEqual({
      end: "paid",
      purchaseId: "buy-b",
      earlier: false,
    });
    expect(server.room()).toBe(0);
  });
});

describe("sheetFailure", () => {
  test("only a real card decline reads declined", () => {
    expect(sheetFailure({ code: "Canceled" })).toEqual({ end: "cancelled" });
    expect(sheetFailure({ code: "Failed", type: "card_error", stripeErrorCode: "card_declined", declineCode: "insufficient_funds" })).toMatchObject({ end: "failed", decline: true });
    expect(sheetFailure({ code: "Failed", declineCode: "generic_decline" })).toMatchObject({ decline: true });
    expect(sheetFailure({ code: "Failed", stripeErrorCode: "expired_card" })).toMatchObject({ decline: true });
  });

  test("an SDK or configuration error is the generic failure", () => {
    expect(sheetFailure({ code: "Failed" })).toEqual({ end: "failed", decline: false, code: "Failed" });
    expect(sheetFailure({ code: "Failed", type: "invalid_request_error", stripeErrorCode: "merchant_id_mismatch" })).toMatchObject({ decline: false });
    expect(sheetFailure({ code: "Unknown" })).toMatchObject({ decline: false });
  });
});
