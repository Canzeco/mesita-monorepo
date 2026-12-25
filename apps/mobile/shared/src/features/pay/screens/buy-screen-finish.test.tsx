import { QueryClient, QueryClientProvider } from "@tanstack/react-query";
import { act, fireEvent, render } from "@testing-library/react-native";
import { Alert, Platform } from "react-native";

import { setSession } from "@/features/auth";

import { buyVoucher, buyVoucherExpress, checkPayment, payCard, readPrepayStatus, replayVoucherBuy } from "../voucher-api";
import { walletReady } from "../wallet-sheet";
import { buyAttempts } from "../buy-attempt";
import { heldBuyOf, midBuy } from "../mid-buy";
import { BuyScreen } from "./buy-screen";

// MESITA-7728: money. A Standard purchase left undecided, then opened again.
// "Finish payment" must send the purchase's OWN request id with the card it
// was started with: a key rebuilt from the card on screen is another request
// id, which the server refuses while Payments is off and, while it is on,
// could open a second purchase. A wallet purchase cannot be finished from
// here, and another guest on the same phone never reads this one's purchase.

const mockReplace = jest.fn();
jest.mock("expo-router", () => {
  const { useEffect } = jest.requireActual("react");
  const router = { replace: (...a: unknown[]) => mockReplace(...a), push: jest.fn(), back: jest.fn() };
  return { useRouter: () => router, useFocusEffect: (run: () => void) => useEffect(run, [run]) };
});
jest.mock("@stripe/stripe-react-native", () => ({ PlatformPay: { ButtonType: {} }, PlatformPayButton: ({ onPress }: { onPress: () => void }) => jest.requireActual("react").createElement(jest.requireActual("react-native").Text, { onPress }, "Wallet") }));
jest.mock("../bank-check", () => ({ runBankCheck: jest.fn(async () => undefined) }));
jest.mock("../wallet-sheet", () => ({ walletReady: jest.fn(async () => false), showWalletSheet: jest.fn() }));
jest.mock("@/components/screen", () => {
  const { createElement, Fragment } = jest.requireActual("react");
  return { Screen: ({ children, footer }: { children: unknown[]; footer: unknown }) => createElement(Fragment, null, ...children, footer) };
});
jest.mock("../voucher-api", () => ({
  ...jest.requireActual("../voucher-api"),
  payCard: jest.fn(),
  buyVoucher: jest.fn(),
  buyVoucherExpress: jest.fn(),
  replayVoucherBuy: jest.fn(),
  cancelPrepay: jest.fn(),
  checkPayment: jest.fn(),
  expressSetup: jest.fn(async () => ({ available: true, wallets: ["google_pay"], country: "MX", currency: "mxn", label: "Casa" })),
  readPrepayStatus: jest.fn(),
}));
jest.mock("@/features/place", () => {
  const special = { rows: [], failed: false, pending: false, reread: jest.fn() };
  const line = { price_cents: 20000, bonus_cents: 2000, credit_cents: 22000, available_after_sec: 0, bonus_after_sec: 10800 };
  return {
    ...jest.requireActual("@/features/place"),
    getPlaceDetail: jest.fn(async () => ({ name: "Casa", money: { currency: "mxn", catalog: { voucher_200: line }, sell: ["voucher_200"], vouchers_on_sale: true } })),
    usePlaceSpecial: () => special,
  };
});
const buy = buyVoucher as jest.Mock;
const express = buyVoucherExpress as jest.Mock;
const replay = replayVoucherBuy as jest.Mock;
const status = readPrepayStatus as jest.Mock;
const check = checkPayment as jest.Mock;
const card = payCard as jest.Mock;

const settle = () => act(async () => { for (let i = 0; i < 5; i++) await new Promise((r) => setTimeout(r, 0)); });
const clients: QueryClient[] = [];
async function open(qty = 2) {
  const client = new QueryClient({ defaultOptions: { queries: { retry: false, gcTime: Infinity } } });
  clients.push(client);
  const view = await render(<QueryClientProvider client={client}><BuyScreen placeId="pl" voucher="voucher_200" qty={qty} name="Small" /></QueryClientProvider>);
  await settle();
  return view;
}
/** The status read the screen is waiting on, answered by the test. */
let answerStatus: (s: string) => void = () => undefined;
const UNFINISHED = { truth: "not_charged", canFinish: true, canBuyAgain: false };

/** Guest g1 taps Pay by card, the bank asks for a check, and the guest leaves
 *  while the purchase is undecided: the attempt is held with its purchase. */
async function leaveCardPurchaseUndecided() {
  const view = await open();
  await fireEvent.press(view.getByText(/^Pay MX/));
  await settle();
  await view.unmount();
  answerStatus("processing");
  await settle();
}

beforeEach(() => {
  jest.clearAllMocks();
  card.mockResolvedValue({ id: "pm_1", brand: "visa", last4: "4242" });
  buy.mockResolvedValue({ purchaseId: "p1", card: { status: "requires_action", payment_intent_id: "pi", client_secret: "s", stripe_account: "a", publishable_key: "k" }, earlier: false, chargedCard: null });
  status.mockImplementation(() => new Promise((resolve) => (answerStatus = resolve)));
  check.mockResolvedValue(UNFINISHED);
  jest.spyOn(Alert, "alert").mockImplementation(() => undefined);
  setSession({ guestId: "g1" });
});
afterEach(() => {
  setSession({ guestId: null });
  clients.splice(0).forEach((c) => c.clear());
  buyAttempts.clear();
});

test("Finish payment sends the held request id and the card it started with, not the card on screen", async () => {
  await leaveCardPurchaseUndecided();
  expect(buy).toHaveBeenCalledTimes(1);
  const sent = buy.mock.calls[0][0];
  expect(midBuy("g1")).toBe(true);

  // The guest changed the saved card meanwhile.
  card.mockResolvedValue({ id: "pm_2", brand: "mastercard", last4: "4444" });
  const again = await open();
  expect(again.getByText("Not charged yet")).toBeTruthy();
  expect(again.queryByText(/^Pay MX/)).toBeNull();
  replay.mockResolvedValue({ purchaseId: "p1", card: { status: "succeeded", payment_intent_id: "pi" }, earlier: false, chargedCard: null });
  await fireEvent.press(again.getByText("Finish payment"));
  await settle();

  expect(replay).toHaveBeenCalledTimes(1);
  expect(replay.mock.calls[0][0]).toEqual({ placeId: "pl", requestId: sent.requestId, cardId: "pm_1", voucher: "voucher_200", qty: 2 });
  // No new buy went out: nothing carries a price or another request id.
  expect(buy).toHaveBeenCalledTimes(1);
  expect(mockReplace).toHaveBeenCalledTimes(1);
  expect(midBuy("g1")).toBe(false);
});

test("Finish payment that the server refuses without closing keeps the request id and asks what is true", async () => {
  await leaveCardPurchaseUndecided();
  const again = await open();
  replay.mockRejectedValue(new Error("offline"));
  await fireEvent.press(again.getByText("Finish payment"));
  await settle();
  expect(check).toHaveBeenCalledTimes(2);
  expect(again.getByText("Finish payment")).toBeTruthy();
  expect(buy).toHaveBeenCalledTimes(1);
  expect(midBuy("g1")).toBe(true);
  await again.unmount();
});

test("a purchase started with Apple Pay or Google Pay draws Check again, never Finish payment", async () => {
  const os = jest.replaceProperty(Platform, "OS", "android");
  (walletReady as jest.Mock).mockResolvedValue(true);
  try {
    express.mockResolvedValue({ purchaseId: "w1", earlier: false, step: { status: "processing", payment_intent_id: "pi" } });
    const view = await open();
    await fireEvent.press(view.getByText("Wallet"));
    await settle();
    await view.unmount();
    answerStatus("processing");
    await settle();
    expect(midBuy("g1")).toBe(true);

    const again = await open();
    expect(again.getByText("You were not charged")).toBeTruthy();
    expect(again.queryByText("Finish payment")).toBeNull();
    expect(again.queryByText(/^Pay MX/)).toBeNull();
    expect(again.queryByText("Wallet")).toBeNull();
    await fireEvent.press(again.getByText("Check again"));
    await settle();
    expect(check).toHaveBeenCalledTimes(2);
    expect(replay).not.toHaveBeenCalled();
    expect(buy).not.toHaveBeenCalled();
    expect(express).toHaveBeenCalledTimes(1);
    await again.unmount();
  } finally {
    os.restore();
    (walletReady as jest.Mock).mockResolvedValue(false);
  }
});

test("a twin purchase the server resumed draws Check again, never Finish payment: this tap's request id has no row", async () => {
  buy.mockResolvedValue({ purchaseId: "twin", card: { status: "requires_action", payment_intent_id: "pi", client_secret: "s", stripe_account: "a", publishable_key: "k" }, earlier: true, resumed: true, chargedCard: null });
  await leaveCardPurchaseUndecided();
  expect(midBuy("g1")).toBe(true);

  const again = await open();
  expect(check).toHaveBeenCalledWith("twin");
  expect(again.getByText("You were not charged")).toBeTruthy();
  expect(again.queryByText("Finish payment")).toBeNull();
  expect(again.queryByText(/^Pay MX/)).toBeNull();
  await fireEvent.press(again.getByText("Check again"));
  await settle();
  expect(check).toHaveBeenCalledTimes(2);
  expect(replay).not.toHaveBeenCalled();
  expect(buy).toHaveBeenCalledTimes(1);
  await again.unmount();
});

// MESITA-7791 (money): the twin had no PaymentIntent yet, so this tap charged
// it and the answer has no `earlier`. Its row still keeps another request id.
test("a twin resumed before it had its PaymentIntent (`resumed`, no `earlier`) draws Check again and the not-charged words, never Finish payment", async () => {
  buy.mockResolvedValue({ purchaseId: "twin", card: { status: "requires_action", payment_intent_id: "pi", client_secret: "s", stripe_account: "a", publishable_key: "k" }, earlier: false, resumed: true, chargedCard: null });
  await leaveCardPurchaseUndecided();
  expect(midBuy("g1")).toBe(true);
  // The ticket reads the same: held with no card.
  expect(heldBuyOf("twin", "g1")).toMatchObject({ placeId: "pl", cardId: null });

  const again = await open();
  expect(check).toHaveBeenCalledWith("twin");
  expect(again.getByText("You were not charged")).toBeTruthy();
  expect(again.queryByText("Finish payment")).toBeNull();
  expect(again.queryByText(/^Pay MX/)).toBeNull();
  await fireEvent.press(again.getByText("Check again"));
  await settle();
  expect(replay).not.toHaveBeenCalled();
  expect(buy).toHaveBeenCalledTimes(1);
  await again.unmount();
});

test("another guest on the same phone sees a plain Pay button, and takes another request id", async () => {
  await leaveCardPurchaseUndecided();
  setSession({ guestId: "g2" });
  expect(midBuy("g2")).toBe(false);
  const view = await open();
  expect(check).not.toHaveBeenCalled();
  expect(view.queryByText("Mesita is checking")).toBeNull();
  expect(view.queryByText("Not charged yet")).toBeNull();
  await fireEvent.press(view.getByText(/^Pay MX/));
  await settle();
  expect(buy).toHaveBeenCalledTimes(2);
  expect(buy.mock.calls[1][0].requestId).not.toBe(buy.mock.calls[0][0].requestId);
  await view.unmount();
  // The first guest's purchase is still theirs.
  expect(midBuy("g1")).toBe(true);
});
