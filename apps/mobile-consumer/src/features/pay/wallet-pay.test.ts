import { EdgeError } from "@/lib/edge";

import type { ExpressSetup, ExpressStep } from "./api";
import { buyAttemptKey } from "./buy-attempt";
import { payWithWallet, phoneWallet, type SheetEnd, walletAmountText } from "./wallet-pay";

// MESITA-5842: Apple Pay / Google Pay on the buy screen. Money path: the
// sheet confirms the server's PaymentIntent for the server's amount, the
// settle replays the same request id, and a refusal (place_cap …) shows no
// sheet at all.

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
  const base = { placeId: "p", voucher: "voucher_1000", priceCents: 100000 };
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

describe("payWithWallet", () => {
  test("the sheet confirms the server's PaymentIntent for the server's amount, then the same request id settles it", async () => {
    const sent: string[] = [];
    const steps: ExpressStep[] = [open(115000), { ...open(115000), status: "succeeded" }];
    const sheet = jest.fn(async (): Promise<SheetEnd> => ({ end: "confirmed" }));
    const end = await payWithWallet({
      open: async () => {
        sent.push("req-1");
        return { purchaseId: "buy-1", step: steps.shift()!, earlier: false };
      },
      sheet,
    });
    expect(end).toEqual({ end: "paid", purchaseId: "buy-1", earlier: false });
    expect(sheet).toHaveBeenCalledTimes(1);
    expect(sheet.mock.calls[0]).toEqual([expect.objectContaining({ amount_cents: 115000, client_secret: "pi_1_secret", stripe_account: "acct_1" })]);
    expect(sent).toEqual(["req-1", "req-1"]);
  });

  test("a voucher above the place's available credit is refused by the server: no sheet, the refusal is the screen's", async () => {
    const sheet = jest.fn(async (): Promise<SheetEnd> => ({ end: "confirmed" }));
    await expect(
      payWithWallet({
        open: async () => {
          throw placeCap();
        },
        sheet,
      }),
    ).rejects.toMatchObject({ code: "place_cap" });
    expect(sheet).not.toHaveBeenCalled();
  });

  test("closing the sheet charges nothing and settles nothing", async () => {
    const opened = jest.fn(async () => ({ purchaseId: "buy-1", step: open(115000), earlier: false }));
    const end = await payWithWallet({ open: opened, sheet: async () => ({ end: "cancelled" }) });
    expect(end).toEqual({ end: "cancelled", purchaseId: "buy-1" });
    expect(opened).toHaveBeenCalledTimes(1);
  });

  test("a declined wallet card, from the sheet or the settle, is declined", async () => {
    expect(await payWithWallet({ open: async () => ({ purchaseId: "b", step: open(1), earlier: false }), sheet: async () => ({ end: "failed", code: "Failed" }) })).toEqual({ end: "declined", purchaseId: "b" });
    const steps = [open(1), open(1)];
    expect(await payWithWallet({ open: async () => ({ purchaseId: "b", step: steps.shift()!, earlier: false }), sheet: async () => ({ end: "confirmed" }) })).toEqual({ end: "declined", purchaseId: "b" });
  });

  test("a bank still deciding is read, not bought; an earlier purchase stays earlier", async () => {
    expect(await payWithWallet({ open: async () => ({ purchaseId: "b", step: { ...open(1), status: "processing" }, earlier: true }), sheet: jest.fn() })).toEqual({ end: "waiting", purchaseId: "b", earlier: true });
    const steps = [open(1), { ...open(1), status: "requires_action" }];
    expect(await payWithWallet({ open: async () => ({ purchaseId: "b", step: steps.shift()!, earlier: false }), sheet: async () => ({ end: "confirmed" }) })).toEqual({ end: "waiting", purchaseId: "b", earlier: false });
  });

  test("two guests' wallets at once for the last slot: the server opens one, the other is refused before any sheet", async () => {
    // A stand-in for wallet_open_purchase's per-place lock: one slot left.
    let room = 1;
    let gate: () => void = () => undefined;
    const lock = new Promise<void>((r) => (gate = r));
    const opened = new Set<string>();
    const server = async (guest: string) => {
      await lock;
      // The settle: the same request id reads the guest's own PaymentIntent.
      if (opened.has(guest)) return { purchaseId: `buy-${guest}`, step: { ...open(115000), status: "succeeded" }, earlier: false };
      if (room <= 0) throw placeCap();
      room -= 1;
      opened.add(guest);
      return { purchaseId: `buy-${guest}`, step: open(115000), earlier: false };
    };
    const sheets: string[] = [];
    const tap = (guest: string) =>
      payWithWallet({
        open: () => server(guest),
        sheet: async () => {
          sheets.push(guest);
          return { end: "confirmed" };
        },
      });
    const both = Promise.allSettled([tap("a"), tap("b")]);
    gate();
    const [a, b] = await both;
    expect(a).toEqual({ status: "fulfilled", value: { end: "paid", purchaseId: "buy-a", earlier: false } });
    expect(b).toMatchObject({ status: "rejected", reason: { code: "place_cap" } });
    expect(room).toBe(0);
    expect(sheets).toEqual(["a"]);
  });
});
