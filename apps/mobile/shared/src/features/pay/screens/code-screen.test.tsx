import { QueryClient, QueryClientProvider } from "@tanstack/react-query";
import { act, fireEvent, render } from "@testing-library/react-native";

import { EdgeError } from "@/lib/edge";

import { answerBill, readPayCode } from "../api";
import { wentToTable } from "../credits-off";
import { CodeScreen } from "./code-screen";

// MESITA-8096: money. The guest gives their waiter the amount on this screen.
// Credits that land meanwhile must never change it, offer to pay it again with
// credits, or be spent: "I paid" sends the credits that were on screen.

jest.mock("expo-router", () => ({ useRouter: () => ({ replace: jest.fn(), push: jest.fn(), back: jest.fn() }), Redirect: () => null }));
jest.mock("expo-keep-awake", () => ({ useKeepAwake: () => undefined }));
jest.mock("@/components/screen", () => {
  const { createElement, Fragment } = jest.requireActual("react");
  return { Screen: ({ children, header, foot }: { children: unknown[]; header: unknown; foot: unknown }) => createElement(Fragment, null, header, ...children, foot) };
});
jest.mock("../api", () => ({ ...jest.requireActual("../api"), readPayCode: jest.fn(), answerBill: jest.fn(), awayPayBill: jest.fn(), listPayPlaces: jest.fn(async () => []) }));
jest.mock("../use-default-card", () => ({ useDefaultCard: () => null }));
jest.mock("../use-bill-offer", () => ({ useBillOffer: () => ({ processing: false, offer: null }) }));
jest.mock("./prepay-line", () => ({ PrepayLine: () => null }));

const read = readPayCode as jest.Mock;
const answer = answerBill as jest.Mock;
const refusal = (code: string, status: number | null) =>
  new EdgeError({ fn: "consumer-bill-answer", kind: status === null ? "network" : "refused", retry: "never", message: code, code, status, body: {}, requestId: null } as ConstructorParameters<typeof EdgeError>[0]);
const settle = (ms = 0) => act(async () => { await new Promise((r) => setTimeout(r, ms)); });

function theBill(version: number, creditCents: number, notReceived = false) {
  return {
    serverTime: new Date().toISOString(), readAt: Date.now(), code: null, typing: null, checkoutLimit: false,
    bill: {
      id: "b", state: "sent", version, currency: "mxn", billCents: 50000, tipCents: 5000, attemptId: null, leftBy: null,
      deadlineAt: "2099-01-01T00:00:00Z", endedBy: null, notMine: false, cancelReason: null, topic: null, testMode: false,
      tender: null, notReceived, paidAt: null, checking: false, otherQuietS: null, place: { id: "p", name: "Casa", photo: null },
      quote: { creditCents, outsideCents: 55000 - creditCents },
    },
  };
}
const clients: QueryClient[] = [];
async function open() {
  const client = new QueryClient({ defaultOptions: { queries: { retry: false, gcTime: Infinity } } });
  clients.push(client);
  const view = await render(<QueryClientProvider client={client}><CodeScreen placeId="p" initialBillId="b" onClose={() => undefined} /></QueryClientProvider>);
  // The buttons arm a second after a change.
  await settle(1200);
  return view;
}
beforeEach(() => {
  jest.clearAllMocks();
  wentToTable.set(null);
  answer.mockResolvedValue(undefined);
});
afterEach(() => clients.splice(0).forEach((c) => c.clear()));

test("credits that land at the table leave the amount alone, also after leaving the screen", async () => {
  read.mockResolvedValue(theBill(1, 22000));
  const view = await open();
  await fireEvent.press(view.getByText("Continue"));
  await view.unmount();

  read.mockResolvedValue(theBill(2, 50000));
  const again = await open();
  expect(again.getByText(/330/)).toBeTruthy();
  expect(again.queryByText("Pay with my credits")).toBeNull();
  await fireEvent.press(again.getByText("I paid"));
  await settle();
  expect(answer).toHaveBeenCalledWith("b", "accept", 2, true, 22000);
  await again.unmount();
}, 15000);

test("I paid on an old version is sent once more, with the same credits", async () => {
  read.mockResolvedValue(theBill(1, 22000));
  const view = await open();
  await fireEvent.press(view.getByText("Continue"));
  read.mockResolvedValue(theBill(2, 50000));
  answer.mockRejectedValueOnce(refusal("quote_changed", 409));
  await fireEvent.press(view.getByText("I paid"));
  await settle();
  expect(answer.mock.calls).toEqual([["b", "accept", 1, true, 22000], ["b", "accept", 2, true, 22000]]);
  await view.unmount();
}, 15000);

test("an I paid whose answer was lost says at once not to pay again", async () => {
  read.mockResolvedValue(theBill(1, 22000));
  const view = await open();
  await fireEvent.press(view.getByText("Continue"));
  answer.mockRejectedValueOnce(refusal("network", null));
  await fireEvent.press(view.getByText("I paid"));
  await settle();
  expect(view.getByText(/Don't pay again/)).toBeTruthy();
  await view.unmount();
}, 15000);
