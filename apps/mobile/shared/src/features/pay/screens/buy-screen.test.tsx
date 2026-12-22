import { QueryClient, QueryClientProvider } from "@tanstack/react-query";
import { act, fireEvent, render } from "@testing-library/react-native";
import { Alert, Platform } from "react-native";

import { setSession } from "@/features/auth";
import { heldSpecials } from "@/features/place";
import { EdgeError } from "@/lib/edge";

import { buyVoucher, buyVoucherExpress, cancelPrepay, readPrepayStatus } from "../api";
import { showWalletSheet, walletReady } from "../wallet-sheet";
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
jest.mock("../api", () => ({
  ...jest.requireActual("../api"),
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

type Answer = { ok: (status: string) => void; no: (code: string) => void };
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
    no: (code) => reject(new EdgeError({ fn: "consumer-voucher-buy", kind: "refusal", retry: "after-fix", code, status: 409, message: code, body: {}, requestId: null })),
  })));
  jest.spyOn(Alert, "alert").mockImplementation(() => undefined);
  setSession({ guestId: "g1" });
});
afterEach(() => {
  setSession({ guestId: null });
  clients.splice(0).forEach((c) => c.clear());
  heldSpecials.all().forEach((h) => heldSpecials.end(h.requestId));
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

// MESITA-7727: money. The sheet broke after it may have been confirmed, and
// the cancel got no answer: no card buy may go out beside it.
test("a wallet purchase the server did not release is held, so Pay sends no card buy", async () => {
  const os = jest.replaceProperty(Platform, "OS", "android");
  (walletReady as jest.Mock).mockResolvedValue(true);
  (buyVoucherExpress as jest.Mock).mockResolvedValue({ purchaseId: "w1", earlier: false, step: { status: "requires_payment_method", payment_intent_id: "pi", client_secret: "s", publishable_key: "k", stripe_account: "a", amount_cents: 20000 } });
  (showWalletSheet as jest.Mock).mockResolvedValue({ end: "failed", decline: false, code: "Failed" });
  (cancelPrepay as jest.Mock).mockRejectedValue(new Error("offline"));
  status.mockResolvedValue("processing");
  const view = await open();
  await fireEvent.press(view.getByText("Wallet"));
  await settle();
  expect(cancelPrepay).toHaveBeenCalledWith("w1");
  expect(heldSpecials.all()).toMatchObject([{ purchaseId: "w1", cardId: null }]);
  await view.unmount();

  // Back on the screen: the wallet's button is gone and Pay sends nothing.
  const again = await open();
  expect(again.queryByText("Wallet")).toBeNull();
  await again.pay();
  expect(buy).not.toHaveBeenCalled();
  await again.unmount();
  os.restore();
  (walletReady as jest.Mock).mockResolvedValue(false);
});
