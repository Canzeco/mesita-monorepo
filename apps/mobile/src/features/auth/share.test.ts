import kv from "expo-sqlite/kv-store";

import { callEdge } from "@/lib/edge";
import { supabase } from "@/lib/supabase";

import { SIGNED_OUT } from "./model";
import { verifyCode } from "./session";
import { captureShareLink } from "./share";
import { setSession } from "./store";

jest.mock("@/lib/edge", () => ({ ...jest.requireActual("@/lib/edge"), callEdge: jest.fn() }));
const call = callEdge as jest.Mock;
const raw = (kv as unknown as { items: Map<string, string> }).items;

const signins = () => call.mock.calls.filter((c) => c[0] === "consumer-phone-signin").map((c) => c[1]);

beforeEach(() => {
  call.mockReset();
  call.mockResolvedValue({ onboarded: true });
  raw.clear();
  setSession(SIGNED_OUT);
  jest.spyOn(supabase.auth, "verifyOtp").mockResolvedValue({ data: { user: { id: "g1" }, session: null }, error: null } as never);
});
afterEach(() => jest.restoreAllMocks());

// MESITA-5060: a new account is credited to the friend who shared the link.
test("a captured share code is sent once and cleared", async () => {
  await captureShareLink("https://mesita.ai/place/pinto?s=abcd1234");
  await captureShareLink("https://mesita.ai/place/other?s=zzzz9999"); // first link wins
  expect(call).toHaveBeenCalledWith("consumer-share-open-track", expect.objectContaining({ code: "abcd1234", place: "pinto" }), expect.anything());

  await verifyCode("+525512345678", "123456");
  setSession(SIGNED_OUT);
  await verifyCode("+525512345678", "123456");

  expect(signins()).toEqual([{ share: expect.objectContaining({ code: "abcd1234", place: "pinto" }) }, {}]);
});

test("a sign-in the server did not take keeps the code for the next one", async () => {
  await captureShareLink("mesita://place/pinto?s=abcd1234");
  call.mockImplementation((name: string) =>
    name === "consumer-phone-signin" ? Promise.reject(new Error("down")) : Promise.resolve({}),
  );
  await verifyCode("+525512345678", "123456");
  call.mockResolvedValue({ onboarded: true });
  setSession(SIGNED_OUT);
  await verifyCode("+525512345678", "123456");
  expect(signins()).toEqual([
    { share: expect.objectContaining({ code: "abcd1234" }) },
    { share: expect.objectContaining({ code: "abcd1234" }) },
  ]);
});
