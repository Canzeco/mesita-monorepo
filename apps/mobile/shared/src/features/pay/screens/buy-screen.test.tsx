import { QueryClient, QueryClientProvider } from "@tanstack/react-query";
import { act, fireEvent, render } from "@testing-library/react-native";
import { Alert, Platform } from "react-native";

import { setSession } from "@/features/auth";
import { heldSpecials } from "@/features/place";
import { EdgeError } from "@/lib/edge";

import { buyVoucher, buyVoucherExpress, cancelPrepay, readPrepayStatus } from "../voucher-api";
import { showWalletSheet, walletReady } from "../wallet-sheet";
import { buyAttempts } from "../buy-attempt";
import { specialAttemptKey } from "../special-buy";
import { BuyScreen } from "./buy-screen";

// MESITA-7727: money. The guest taps Pay on a Special voucher, leaves, comes
// back and taps again while the first answer is out: one request id, and a
// first send that succeeds after its screen is gone is said, never repeated.

const mockReplace = jest.fn();
jest.mock("expo-router", () => {
  const { useEffect } = jest.requireActual("react");
  const router = { replace: (...a: unknown[]) => mockReplace(...a), push: jest.fn() };
  return { useRouter: () => router, useFocusEffect: (run: () => void) => useEffect(run, [run]) };
});
jest.mock("@stripe/stripe-react-native", () => ({ PlatformPay: { ButtonType: {} }, PlatformPayButton: ({ onPress }: { onPress: () => void }) => jest.requireActual("react").createElement(jest.requireActual("react-native").Text, { onPress }, "Wallet") }));
jest.mock("../bank-check", () => ({ runBankCheck: jest.fn() }));
jest.mock("../wallet-sheet", () => ({ walletReady: jest.fn(async () => false), showWalletSheet: jest.fn() }));
jest.mock("@/components/screen", () => {
  const { createElement, Fragment } = jest.requireActual("react");
  return { Screen: ({ children, footer }: { children: unknown[]; footer: unknown }) => createElement(Fragment, null, ...children, footer) };
});
jest.mock("../voucher-api", () => ({
  ...jest.requireActual("../voucher-api"),
  payCard: jest.fn(async () => ({ id: "pm_1", brand: "visa", last4: "4242" })),
  buyVoucher: jest.fn(),
  buyVoucherExpress: jest.fn(),
  cancelPrepay: jest.fn(),
  expressSetup: jest.fn(async () => ({ available: true, wallets: ["google_pay"], country: "MX", currency: "mxn", label: "Casa" })),
  readPrepayStatus: jest.fn(),
}));
jest.mock("@/features/place", () => {
  const row = { voucher: "special_small", price_cents: 20000, bonus_cents: 6666, credit_cents: 26666, available_after_sec: 0, left_count: 1, on_sale: true, reason: null, max_qty: 1 };
  const special = { rows: [row], failed: false, pending: false, reread: jest.fn() };
  return {
    ...jest.requireActual("@/features/place"),
    getPlaceDetail: jest.fn(async () => ({ name: "Casa", money: { currency: "mxn", catalog: {}, sell: [] } })),
    usePlaceSpecial: () => special,
  };
});
const buy = buyVoucher as jest.Mock;
const status = readPrepayStatus as jest.Mock;

type Answer = { ok: (status: string) => void; no: (code: string, retry?: EdgeError["retry"]) => void };
let sends: Answer[] = [];
const settle = () => act(async () => { for (let i = 0; i < 5; i++) await new Promise((r) => setTimeout(r, 0)); });
const clients: QueryClient[] = [];
async function open() {
  const client = new QueryClient({ defaultOptions: { queries: { retry: false, gcTime: Infinity } } });
  clients.push(client);
  const view = await render(<QueryClientProvider client={client}><BuyScreen placeId="pl" voucher="special_small" qty={1} name="Special Small" /></QueryClientProvider>);
  await settle();
  return { ...view, pay: async () => { await fireEvent.press(view.getByText(/^Pay MX/)); await settle(); } };
}

beforeEach(() => {
  jest.clearAllMocks();
  sends = [];
  buy.mockImplementation(() => new Promise((resolve, reject) => sends.push({
    ok: (s) => resolve({ purchaseId: "p1", card: { status: s, payment_intent_id: "pi" }, earlier: false, chargedCard: null }),
    no: (code, retry = "after-fix") => reject(new EdgeError({ fn: "consumer-voucher-buy", kind: "refusal", retry, code, status: 409, message: code, body: {}, requestId: null })),
  })));
  jest.spyOn(Alert, "alert").mockImplementation(() => undefined);
  setSession({ guestId: "g1" });
});
afterEach(() => {
  setSession({ guestId: null });
  clients.splice(0).forEach((c) => c.clear());
  heldSpecials.all().forEach((h) => heldSpecials.end(h.requestId));
  // Each test starts on a first try.
  buyAttempts.end(specialAttemptKey({ guestId: "g1", placeId: "pl", voucher: "special_small" }));
});

test("a tap after coming back resends the same request id, and a refusal of it does not free it", async () => {
  const first = await open();
  await first.pay();
  await first.unmount();
  const second = await open();
  await second.pay();
  expect(buy).toHaveBeenCalledTimes(2);
  expect(buy.mock.calls[1][0]).toEqual(buy.mock.calls[0][0]);

  sends[1].no("price_changed");
  await settle();
  expect(second.getByText(/still being confirmed/)).toBeTruthy();
  expect(second.queryByText(/Try again/)).toBeNull();

  // The first send went through after its screen was left: the open screen
  // reads it paid and says so. No third buy was sent.
  status.mockResolvedValue("paid");
  sends[0].ok("succeeded");
  await settle();
  expect(Alert.alert).toHaveBeenCalledTimes(1);
  expect(mockReplace).toHaveBeenCalledTimes(1);
  expect(buy).toHaveBeenCalledTimes(2);
  expect(heldSpecials.all()).toEqual([]);
});

test("a purchase paid after the guest left is said when the buy screen opens again", async () => {
  const first = await open();
  await first.pay();
  await first.unmount();
  sends[0].ok("succeeded");
  await settle();
  expect(mockReplace).not.toHaveBeenCalled();
  status.mockResolvedValue("paid");
  await open();
  expect(Alert.alert).toHaveBeenCalledTimes(1);
  expect(mockReplace).toHaveBeenCalledTimes(1);
  expect(buy).toHaveBeenCalledTimes(1);
});

test("a purchase already on its way another way says so and is not held", async () => {
  const view = await open();
  await view.pay();
  sends[0].no("in_progress");
  await settle();
  expect(view.getByText("Your purchase is already on its way.")).toBeTruthy();
  expect(view.queryByText(/still being confirmed/)).toBeNull();
  expect(heldSpecials.all()).toEqual([]);
});

// MESITA-7727: money. The first try fails while the second, under the same
// request id, is unknown: that one may be charged, so the id is not freed.
test("a first try that failed does not free the request id while another send is unknown", async () => {
  const first = await open();
  await first.pay();
  await first.unmount();
  const view = await open();
  await view.pay();
  sends[0].no("card_failed");
  await settle();
  sends[1].no("timeout", "reconcile-first");
  await settle();
  expect(view.queryByText(/Nothing was charged/)).toBeNull();
  await view.pay();
  expect(buy).toHaveBeenCalledTimes(3);
  expect(buy.mock.calls[2][0].requestId).toBe(buy.mock.calls[0][0].requestId);
});

describe("by wallet", () => {
  const express = buyVoucherExpress as jest.Mock;
  const sheet = showWalletSheet as jest.Mock;
  const cancel = cancelPrepay as jest.Mock;
  let os: { restore: () => void };
  beforeEach(() => {
    os = jest.replaceProperty(Platform, "OS", "android");
    (walletReady as jest.Mock).mockResolvedValue(true);
    express.mockResolvedValue({ purchaseId: "w1", earlier: false, step: { status: "requires_payment_method", payment_intent_id: "pi", client_secret: "s", publishable_key: "k", stripe_account: "a", amount_cents: 20000 } });
    status.mockResolvedValue("processing");
  });
  afterEach(() => {
    os.restore();
    (walletReady as jest.Mock).mockResolvedValue(false);
  });
  const tapWallet = async (view: Awaited<ReturnType<typeof open>>) => {
    await fireEvent.press(view.getByText("Wallet"));
    await settle();
  };

  // MESITA-7727: money. The sheet broke after it may have been confirmed: no
  // card buy goes out beside it, also while the cancel is still out.
  test("a purchase the server did not release is held from before the sheet, so Pay sends no card buy", async () => {
    let heldAtSheet = 0;
    sheet.mockImplementation(async () => {
      heldAtSheet = heldSpecials.all().length;
      return { end: "failed", decline: false, code: "Failed" };
    });
    let lose: (e: Error) => void = () => undefined;
    cancel.mockImplementationOnce(() => new Promise((_, reject) => (lose = reject))).mockRejectedValue(new Error("offline"));
    const view = await open();
    await tapWallet(view);
    expect(heldAtSheet).toBe(1);
    // Left while the cancel is out, and opened again.
    await view.unmount();
    const again = await open();
    expect(again.queryByText("Wallet")).toBeNull();
    lose(new Error("offline"));
    await settle();
    expect(heldSpecials.all()).toMatchObject([{ purchaseId: "w1", cardId: null }]);
    await again.pay();
    expect(cancel).toHaveBeenLastCalledWith("w1");
    expect(buy).not.toHaveBeenCalled();
    await again.unmount();
  });

  test("a purchase the server released leaves nothing held", async () => {
    sheet.mockResolvedValue({ end: "cancelled" });
    cancel.mockResolvedValue("cancelled");
    const view = await open();
    await tapWallet(view);
    expect(heldSpecials.all()).toEqual([]);
    expect(view.getByText("Wallet")).toBeTruthy();
  });

  // MESITA-7727: money. Two guests on one phone never share a request id, so
  // the second one's cancel cannot drop the first one's undecided purchase.
  test("another guest's wallet buy takes its own request id and keeps the first one's purchase", async () => {
    sheet.mockResolvedValue({ end: "failed", decline: false, code: "Failed" });
    cancel.mockRejectedValue(new Error("offline"));
    const first = await open();
    await tapWallet(first);
    await first.unmount();
    setSession({ guestId: "g2" });
    cancel.mockResolvedValue("cancelled");
    await tapWallet(await open());
    expect(express.mock.calls[1][0].requestId).not.toBe(express.mock.calls[0][0].requestId);
    expect(heldSpecials.all()).toMatchObject([{ guestId: "g1", purchaseId: "w1" }]);
  });

  // MESITA-7727: money. The wallet buy opens only after the guest left and paid
  // by card: no sheet asks again, and the card's purchase stays held, also when
  // the cancel is lost.
  test("a wallet buy that opens after its screen is gone shows no sheet and keeps the card's purchase", async () => {
    let opens: (a: unknown) => void = () => undefined;
    const answer = await express();
    express.mockImplementationOnce(() => new Promise((resolve) => (opens = resolve)));
    cancel.mockRejectedValue(new Error("offline"));
    const first = await open();
    await tapWallet(first);
    await first.unmount();
    const again = await open();
    await again.pay();
    opens(answer);
    await settle();
    expect(sheet).not.toHaveBeenCalled();
    expect(cancel).toHaveBeenCalledWith("w1");
    expect(heldSpecials.all()).toMatchObject([{ cardId: "pm_1", requestId: buy.mock.calls[0][0].requestId }]);
  });
});
