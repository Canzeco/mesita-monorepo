import { callEdge, EdgeError } from "@/lib/edge";

import { createPlace } from "./api";

jest.mock("expo-web-browser", () => ({ openBrowserAsync: jest.fn(() => Promise.resolve({ type: "opened" })) }));
jest.mock("@/lib/edge", () => ({ ...jest.requireActual("@/lib/edge"), callEdge: jest.fn() }));
const call = callEdge as jest.Mock;

beforeEach(() => jest.clearAllMocks());

// MESITA-5180: money. While adding is paid, the phone never ends up with a free create.
test("a 402 payment_required is a trip to mesita.ai, sent once, never a created place", async () => {
  call.mockRejectedValue(
    new EdgeError({
      fn: "consumer-web-create-place",
      kind: "refusal",
      retry: "after-fix",
      code: "payment_required",
      status: 402,
      message: "m",
      body: { price_cents: 100, currency: "usd" },
      requestId: null,
    }),
  );
  await expect(createPlace("g1")).resolves.toEqual({ kind: "web", priceCents: 100 });
  expect(call).toHaveBeenCalledTimes(1);
  expect(call.mock.calls[0][0]).toBe("consumer-web-create-place");
});

test("an existing place still opens", async () => {
  call.mockResolvedValue({ ok: true, place: { id: "p1", name: "Pinto" } });
  await expect(createPlace("g1")).resolves.toEqual({ kind: "opened", id: "p1", name: "Pinto" });
});