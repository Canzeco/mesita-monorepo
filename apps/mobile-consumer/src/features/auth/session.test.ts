import { waitFor } from "@testing-library/react-native";
import kv from "expo-sqlite/kv-store";

import { callEdge, EdgeError } from "@/lib/edge";
import { pushEpoch, registerPush } from "@/lib/push";
import { keepReads, queryClient, saveReads } from "@/lib/query";
import { secret } from "@/lib/storage";
import { supabase } from "@/lib/supabase";

import { SIGNED_OUT } from "./model";
import { deleteAccount, expire, hear, signOut, start, verifyCode } from "./session";
import { getSession, setSession } from "./store";
import { rememberTarget, settleTarget, takeTarget } from "./target";

jest.mock("@/lib/edge", () => ({ ...jest.requireActual("@/lib/edge"), callEdge: jest.fn() }));
const call = callEdge as jest.Mock;
const raw = (kv as unknown as { items: Map<string, string> }).items;
const KEPT = "mesita.reads.g1";

async function memberWithReads() {
  setSession({ ...SIGNED_OUT, settled: true, guestId: "g1" });
  await keepReads("g1");
  await queryClient.fetchQuery({ queryKey: ["mine"], queryFn: async () => "Ana", meta: { persist: true } });
  await saveReads("g1");
  await secret.set("mesita.session", JSON.stringify({ user: { id: "g1" } }));
  expect(raw.has(KEPT)).toBe(true);
}

function nothingLeft() {
  expect(raw.has(KEPT)).toBe(false);
  expect(queryClient.getQueryCache().getAll()).toEqual([]);
}

beforeEach(() => {
  call.mockReset();
  raw.clear();
  setSession(SIGNED_OUT);
  jest.spyOn(supabase.auth, "signOut").mockResolvedValue({ error: null });
});
afterEach(() => {
  jest.restoreAllMocks();
  jest.useRealTimers();
});

test("a failed push unregister still signs out and remembers this install", async () => {
  await memberWithReads();
  call.mockRejectedValueOnce(new Error("down"));
  await signOut();
  nothingLeft();
  expect(getSession().guestId).toBeNull();
  expect(call).toHaveBeenCalledWith(
    "consumer-push-unregister",
    expect.objectContaining({ install_id: expect.any(String) }),
    expect.anything(),
    { mutation: true },
  );
  expect(raw.get("mesita.push.drop")).toEqual(expect.any(String));
});

test("sign-out during a registration unregisters after it lands, and drops the one still waiting", async () => {
  await memberWithReads();
  const order: string[] = [];
  let land: () => void = () => undefined;
  call.mockImplementation((name: string) => {
    order.push(name);
    if (name === "consumer-push-register" && order.length === 1) return new Promise((resolve) => (land = () => resolve({})));
    return Promise.resolve({});
  });
  const before = pushEpoch();
  const onTheWire = registerPush("ExponentPushToken[a]", before);
  await new Promise((r) => setTimeout(r, 0));
  expect(order).toEqual(["consumer-push-register"]);
  const out = signOut();
  const waiting = registerPush("ExponentPushToken[a]", before);
  // Asked for while the sign-out runs (a foreground, a token roll): not sent either.
  const during = registerPush("ExponentPushToken[a]", pushEpoch());
  await new Promise((r) => setTimeout(r, 0));
  expect(order).toEqual(["consumer-push-register"]);
  land();
  await out;
  await expect(onTheWire).resolves.toBe(true);
  await expect(waiting).resolves.toBe(false);
  await expect(during).resolves.toBe(false);
  expect(order).toEqual(["consumer-push-register", "consumer-push-unregister"]);
  // The next member registers in the new epoch.
  await expect(registerPush("ExponentPushToken[a]", pushEpoch())).resolves.toBe(true);
  expect(order).toEqual(["consumer-push-register", "consumer-push-unregister", "consumer-push-register"]);
});

test("sign-out leaves nothing of the guest on the device", async () => {
  await memberWithReads();
  rememberTarget("/me");
  await signOut();
  nothingLeft();
  expect(await secret.get("mesita.session")).toBeNull();
  expect(getSession()).toMatchObject({ guestId: null, notice: null });
  expect(takeTarget("open", true)).toBeNull();
});

test("deleting the account does too; a refused deletion keeps everything", async () => {
  await memberWithReads();
  call.mockRejectedValueOnce(new Error("no"));
  await expect(deleteAccount()).rejects.toThrow("no");
  expect(getSession().guestId).toBe("g1");
  expect(raw.has(KEPT)).toBe(true);
  call.mockResolvedValueOnce({});
  await deleteAccount();
  nothingLeft();
});

test("a suspension empties the reads and says the server's sentence", async () => {
  await memberWithReads();
  hear({ code: "suspended", message: "Write to us." });
  // forgetReads is not handed back by hear: wait on what it does, not on a clock.
  await waitFor(nothingLeft);
  expect(getSession()).toMatchObject({ guestId: "g1", suspended: "Write to us." });
});

test("an expired session drops the session and the reads, says why, and keeps the target", async () => {
  await memberWithReads();
  settleTarget(false);
  rememberTarget("/me?when=past");
  await expire();
  nothingLeft();
  expect(getSession()).toMatchObject({ guestId: null, notice: "You were signed out. Sign in again." });
  expect(takeTarget("open", true)).toBe("/me?when=past");
});

test("an expired session unregisters this install too, and a failure is retried before the next guest registers", async () => {
  await memberWithReads();
  call.mockRejectedValueOnce(new Error("session gone"));
  await expire();
  expect(call).toHaveBeenCalledWith("consumer-push-unregister", expect.anything(), expect.anything(), { mutation: true });
  expect(raw.get("mesita.push.drop")).toEqual(expect.any(String));
  expect(getSession().guestId).toBeNull();

  // The next sign-in: the retry takes its turn ahead of that guest's registration (MESITA-5987).
  call.mockReset();
  call.mockResolvedValue({});
  jest.spyOn(supabase.auth, "verifyOtp").mockResolvedValue({ data: { user: { id: "g2" }, session: null }, error: null } as never);
  await verifyCode("+525512345678", "123456");
  // The app registers once it sees the member: the retry is already in line.
  await expect(registerPush("ExponentPushToken[b]", pushEpoch())).resolves.toBe(true);
  expect(call.mock.calls.map((c) => c[0]).filter((name: string) => name.includes("-push-"))).toEqual([
    "consumer-push-unregister",
    "consumer-push-register",
  ]);
  expect(raw.has("mesita.push.drop")).toBe(false);
});

test("a dead session heard twice, or by a visitor, is heard once", async () => {
  await memberWithReads();
  hear({ code: "session" });
  hear({ code: "session" });
  // The one way out in progress: expire() joins it, so this awaits the real promise.
  await expire();
  expect(supabase.auth.signOut).toHaveBeenCalledTimes(1);
  expect(supabase.auth.signOut).toHaveBeenCalledWith({ scope: "local" });
});

test("a Business door's google_only keeps the session", async () => {
  await memberWithReads();
  hear({ code: "google_only" });
  expect(getSession()).toMatchObject({ guestId: "g1" });
  expect(supabase.auth.signOut).not.toHaveBeenCalled();
  expect(raw.has(KEPT)).toBe(true);
});

test("update_app moves the gate and touches nothing else", async () => {
  await memberWithReads();
  hear({ code: "update_app" });
  expect(getSession()).toMatchObject({ updateRequired: true, guestId: "g1" });
  expect(raw.has(KEPT)).toBe(true);
});

test("starting reads the device and no network", async () => {
  await secret.set("mesita.session", JSON.stringify({ user: { id: "g1" } }));
  await start();
  expect(getSession()).toMatchObject({ settled: true, guestId: "g1" });
  expect(call).not.toHaveBeenCalled();
});

test("a storage that does not answer opens as a visitor in five seconds, and a late session is adopted", async () => {
  jest.useFakeTimers();
  let answer!: (v: string) => void;
  jest.spyOn(secret, "get").mockImplementationOnce(() => new Promise((done) => (answer = done)));
  const started = start();
  await jest.advanceTimersByTimeAsync(5000);
  expect(getSession()).toMatchObject({ settled: true, guestId: null });
  answer(JSON.stringify({ user: { id: "g1" } }));
  await started;
  expect(getSession().guestId).toBe("g1");
});

// MESITA-6318: a failed second step left the app signed in with no account.
test("a right code whose second step fails is an error, and Verify retries that step, not the spent code", async () => {
  const verify = jest
    .spyOn(supabase.auth, "verifyOtp")
    .mockResolvedValue({ data: { user: { id: "g1" }, session: null }, error: null } as never);
  call.mockRejectedValueOnce(
    new EdgeError({ fn: "f", kind: "network", retry: "safe", code: "network", status: null, message: "", body: {}, requestId: null }),
  );
  expect(await verifyCode("+52", "123456")).toBeInstanceOf(EdgeError);
  expect(getSession().guestId).toBeNull();
  call.mockResolvedValueOnce({ onboarded: false });
  expect(await verifyCode("+52", "123456")).toBeNull();
  expect(verify).toHaveBeenCalledTimes(1);
  expect(getSession()).toMatchObject({ guestId: "g1", onboarded: false });
});
