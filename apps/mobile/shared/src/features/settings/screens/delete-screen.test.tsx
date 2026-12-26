import { QueryClient, QueryClientProvider } from "@tanstack/react-query";
import { act, fireEvent, render } from "@testing-library/react-native";
import { Alert, type AlertButton } from "react-native";

import { deleteMyAccount, setSession, signOut } from "@/features/auth";

import { DeleteScreen } from "./delete-screen";

// MESITA-7796 (auth, data loss). The Delete screen is the one caller that
// closes an account: it signs out only after the deletion lands, and a refused
// deletion leaves the guest signed in.

jest.mock("expo-router", () => {
  const router = { replace: jest.fn(), push: jest.fn(), back: jest.fn() };
  return { useRouter: () => router };
});
jest.mock("@/features/auth", () => ({ ...jest.requireActual("@/features/auth"), deleteMyAccount: jest.fn(), signOut: jest.fn() }));
jest.mock("@/features/wallet", () => ({
  ...jest.requireActual("@/features/wallet"),
  walletQuery: () => ({ queryKey: ["wallet-test"], queryFn: async () => [] }),
}));

const remove = deleteMyAccount as jest.Mock;
const leave = signOut as jest.Mock;
const settle = () => act(async () => { for (let i = 0; i < 5; i++) await new Promise((r) => setTimeout(r, 0)); });
const clients: QueryClient[] = [];

/** Opens the screen, presses Delete account and confirms in the alert. */
async function confirmDelete() {
  const alert = jest.spyOn(Alert, "alert").mockImplementation(() => undefined);
  const client = new QueryClient({ defaultOptions: { queries: { retry: false, gcTime: Infinity } } });
  clients.push(client);
  const view = await render(<QueryClientProvider client={client}><DeleteScreen /></QueryClientProvider>);
  await settle();
  await fireEvent.press(view.getByText("Delete account"));
  const buttons = alert.mock.calls[0]?.[2] as AlertButton[];
  const confirm = buttons.find((b) => b.style === "destructive");
  await act(async () => confirm?.onPress?.());
  await settle();
  return { view, alert };
}

beforeEach(() => {
  remove.mockReset();
  leave.mockReset().mockResolvedValue(undefined);
  setSession({ guestId: "g1" });
});
afterEach(() => {
  jest.restoreAllMocks();
  setSession({ guestId: null });
  clients.splice(0).forEach((c) => c.clear());
});

test("a confirmed deletion that lands signs out once, after it", async () => {
  const order: string[] = [];
  remove.mockImplementation(async () => void order.push("delete"));
  leave.mockImplementation(async () => void order.push("signOut"));
  const { view } = await confirmDelete();
  expect(remove).toHaveBeenCalledWith(false);
  expect(order).toEqual(["delete", "signOut"]);
  await view.unmount();
});

test("a refused deletion does not sign out: the guest stays signed in and is told", async () => {
  remove.mockRejectedValue(new Error("no"));
  const { view, alert } = await confirmDelete();
  expect(remove).toHaveBeenCalledTimes(1);
  expect(leave).not.toHaveBeenCalled();
  // The ask, then the alert that says it failed.
  expect(alert).toHaveBeenCalledTimes(2);
  await view.unmount();
});
