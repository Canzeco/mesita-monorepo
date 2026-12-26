import { QueryClient, QueryClientProvider } from "@tanstack/react-query";
import { act, renderHook } from "@testing-library/react-native";
import type { ReactNode } from "react";
import { Alert, type AlertButton } from "react-native";

import { WALLET_KEY } from "@/features/wallet";
import { EdgeError } from "@/lib/edge";
import { toast } from "@/lib/toast";

import { takeBackGift } from "./gift";
import { useTakeBackGift } from "./use-take-back-gift";

// Taking a gift back moves money: the confirm button is the only way in, and
// however the server answers, the caller's busy state ends and the wallet is
// read again.

jest.mock("./gift", () => ({ ...jest.requireActual("./gift"), takeBackGift: jest.fn() }));
jest.mock("@/lib/toast", () => ({ toast: jest.fn() }));
jest.mock("@/lib/i18n/useT", () => ({ useT: () => (key: string) => key }));

const takeBack = takeBackGift as jest.Mock;
const said = toast as jest.Mock;
const gift = { id: "gift-1", amount: "MX$200", place: "Rosetta" };

async function setUp() {
  const client = new QueryClient();
  const invalidate = jest.spyOn(client, "invalidateQueries").mockResolvedValue();
  const alert = jest.spyOn(Alert, "alert").mockImplementation(() => {});
  const on = { start: jest.fn(), end: jest.fn() };
  const wrapper = ({ children }: { children: ReactNode }) => <QueryClientProvider client={client}>{children}</QueryClientProvider>;
  const { result } = await renderHook(() => useTakeBackGift(), { wrapper });
  result.current(gift, on);
  const buttons = alert.mock.calls[0]?.[2] as AlertButton[];
  return { invalidate, on, buttons, confirm: () => act(async () => buttons[1].onPress?.()) };
}

afterEach(() => jest.restoreAllMocks());
beforeEach(() => jest.clearAllMocks());

it("asks first: nothing is taken back until the guest confirms", async () => {
  const { on, buttons } = await setUp();
  expect(buttons.map((button) => button.text)).toEqual(["tickets.label.keepItOpen", "tickets.label.takeItBack"]);
  expect(buttons[0].style).toBe("cancel");
  expect(takeBack).not.toHaveBeenCalled();
  expect(on.start).not.toHaveBeenCalled();
});

it("confirm takes that gift back, then ends busy and reads the wallet again", async () => {
  takeBack.mockResolvedValue({ amountCents: 20000, currency: "mxn" });
  const { invalidate, on, confirm } = await setUp();
  await confirm();
  expect(on.start).toHaveBeenCalledTimes(1);
  expect(takeBack).toHaveBeenCalledWith("gift-1");
  expect(said).toHaveBeenCalledWith("pay.send.backInBalance");
  expect(on.end).toHaveBeenCalledTimes(1);
  expect(invalidate).toHaveBeenCalledWith({ queryKey: WALLET_KEY });
});

it("a refusal says its own line, then ends busy and reads the wallet again", async () => {
  takeBack.mockRejectedValue(new EdgeError({ fn: "consumer-gift-take-back", kind: "refusal", retry: "never", code: "claimed", status: 409, message: "claimed", body: {}, requestId: null }));
  const { invalidate, on, confirm } = await setUp();
  await confirm();
  expect(said).toHaveBeenCalledWith("pay.giftRefusal.claimed");
  expect(on.end).toHaveBeenCalledTimes(1);
  expect(invalidate).toHaveBeenCalledWith({ queryKey: WALLET_KEY });
});

it("any other failure says the plain line", async () => {
  takeBack.mockRejectedValue(new Error("offline"));
  const { on, confirm } = await setUp();
  await confirm();
  expect(said).toHaveBeenCalledWith("pay.send.takeBackFailed");
  expect(on.end).toHaveBeenCalledTimes(1);
});
