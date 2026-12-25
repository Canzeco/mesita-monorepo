import { QueryClient, QueryClientProvider } from "@tanstack/react-query";
import { act, render } from "@testing-library/react-native";

import { setSession } from "@/features/auth";
import { buyAttemptKey, buyAttempts } from "@/features/pay/buy-attempt";
import { checkPayment } from "@/features/pay/voucher-api";

import type { Credit } from "../credit";
import { CreditScreen } from "./credit-screen";

// MESITA-7791 (money). The ticket of a purchase this phone holds with no card
// (a twin the server resumed, a wallet) never draws Finish payment: its row
// keeps another request id, so nothing can be finished from here.

jest.mock("expo-router", () => {
  const router = { replace: jest.fn(), push: jest.fn(), back: jest.fn() };
  return { useRouter: () => router, useIsFocused: () => false };
});
jest.mock("@/features/pay/voucher-api", () => ({ ...jest.requireActual("@/features/pay/voucher-api"), checkPayment: jest.fn() }));
jest.mock("@/features/wallet", () => ({
  ...jest.requireActual("@/features/wallet"),
  walletQuery: (select: (read: unknown) => unknown) => ({ queryKey: ["wallet-test"], queryFn: async () => ({}), select }),
}));
const mockCredit = {
  title: "Small", place: "Casa", placeId: "pl", placeLinkId: "pl", state: null,
  kind: "processing", big: "MX$200", lines: [], facts: [], events: [], testMode: false, purchaseId: "twin", giftId: null, canPay: false, canGift: false, legal: null,
} as unknown as Credit;
jest.mock("../credit", () => ({ ...jest.requireActual("../credit"), creditFrom: () => mockCredit }));

const settle = () => act(async () => { for (let i = 0; i < 5; i++) await new Promise((r) => setTimeout(r, 0)); });
const clients: QueryClient[] = [];
async function open() {
  const client = new QueryClient({ defaultOptions: { queries: { retry: false, gcTime: Infinity } } });
  clients.push(client);
  const view = await render(<QueryClientProvider client={client}><CreditScreen placeId="pl" entryKey="twin" /></QueryClientProvider>);
  await settle();
  return view;
}
function hold(cardId: string | null) {
  const key = buyAttemptKey({ guestId: "g1", placeId: "pl", voucher: "voucher_200", qty: 2, cardId: "pm_1", priceCents: 20000 });
  const attempt = buyAttempts.take(key, () => "r1");
  buyAttempts.hold(key, attempt.id, { guestId: "g1", purchaseId: "twin", placeId: "pl", voucher: "voucher_200", qty: 2, name: "Small", cardId });
}

beforeEach(() => {
  (checkPayment as jest.Mock).mockResolvedValue({ truth: "not_charged", canFinish: true, canBuyAgain: false });
  setSession({ guestId: "g1" });
});
afterEach(() => {
  setSession({ guestId: null });
  clients.splice(0).forEach((c) => c.clear());
  buyAttempts.clear();
});

test("the ticket of a held purchase with no card draws Check again and the not-charged words, never Finish payment", async () => {
  hold(null);
  const view = await open();
  expect(view.getByText("You were not charged")).toBeTruthy();
  expect(view.getByText("Check again")).toBeTruthy();
  expect(view.queryByText("Finish payment")).toBeNull();
  await view.unmount();
});

test("the ticket of a held card purchase still draws Finish payment", async () => {
  hold("pm_1");
  const view = await open();
  expect(view.getByText("Finish payment")).toBeTruthy();
  await view.unmount();
});
