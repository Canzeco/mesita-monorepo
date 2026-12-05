import { registerPush } from "@/lib/push";
import { report } from "@/lib/report";

import { askForPush, forgetSentPush, syncPush } from "./push";

jest.mock("@/lib/push", () => ({ registerPush: jest.fn(async () => true), pushEpoch: () => 0 }));
jest.mock("@/lib/report", () => ({ report: jest.fn() }));

const register = registerPush as jest.Mock;
const reported = report as jest.Mock;

function phone(granted: boolean, answer = granted) {
  const n = {
    getPermissionsAsync: jest.fn(async () => ({ granted })),
    requestPermissionsAsync: jest.fn(async () => ({ granted: answer })),
    getExpoPushTokenAsync: jest.fn(async () => ({ data: "ExponentPushToken[a]" })),
  };
  return { n, load: async () => n as never };
}

beforeEach(() => {
  register.mockReset().mockResolvedValue(true);
  reported.mockReset();
  forgetSentPush();
});

test("a phone that already allows notifications registers on launch, without asking", async () => {
  const { n, load } = phone(true);
  await syncPush("en-US", load);
  expect(n.requestPermissionsAsync).not.toHaveBeenCalled();
  expect(register).toHaveBeenCalledWith("ExponentPushToken[a]", 0);
});

test("a guest who denied is not asked on launch and sends nothing", async () => {
  const { n, load } = phone(false);
  await syncPush("en-US", load);
  expect(n.requestPermissionsAsync).not.toHaveBeenCalled();
  expect(register).not.toHaveBeenCalled();
});

test("the same token and languages are sent once; a language change sends again", async () => {
  const { load } = phone(true);
  await Promise.all([syncPush("en-US", load), syncPush("en-US", load)]);
  expect(register).toHaveBeenCalledTimes(1);
  await syncPush("es-MX", load);
  expect(register).toHaveBeenCalledTimes(2);
});

test("a failed registration is reported with its reason and sent again next time", async () => {
  const { load } = phone(true);
  register.mockRejectedValueOnce(Object.assign(new Error("down"), { code: "unavailable" }));
  await syncPush("en-US", load);
  expect(reported).toHaveBeenCalledWith(expect.any(Error), { name: "push_register", code: "unavailable" });
  await syncPush("en-US", load);
  expect(register).toHaveBeenCalledTimes(2);
});

test("Allow notifications asks, and registers only on a yes", async () => {
  const no = phone(false, false);
  await askForPush("en-US", no.load);
  expect(no.n.requestPermissionsAsync).toHaveBeenCalled();
  expect(register).not.toHaveBeenCalled();
  const yes = phone(false, true);
  yes.n.getPermissionsAsync.mockResolvedValueOnce({ granted: false }).mockResolvedValue({ granted: true });
  await askForPush("en-US", yes.load);
  expect(register).toHaveBeenCalledWith("ExponentPushToken[a]", 0);
});

test("a registration that finishes after the member left does not skip the next member's", async () => {
  const { load } = phone(true);
  let land: (taken: boolean) => void = () => undefined;
  register.mockImplementationOnce(() => new Promise<boolean>((resolve) => (land = resolve)));
  const first = syncPush("en-US", load);
  await new Promise((r) => setTimeout(r, 0));
  expect(register).toHaveBeenCalledTimes(1);
  forgetSentPush();
  land(true);
  await first;
  await syncPush("en-US", load);
  expect(register).toHaveBeenCalledTimes(2);
});

test("a registration asked for before the member left is never sent", async () => {
  const { load } = phone(true);
  const stale = syncPush("en-US", load);
  forgetSentPush();
  await stale;
  expect(register).not.toHaveBeenCalled();
});

test("a failed Allow notifications is reported with its reason and does not throw", async () => {
  const { n, load } = phone(false);
  n.requestPermissionsAsync.mockRejectedValueOnce(Object.assign(new Error("no"), { code: "E_PERMISSIONS" }));
  await expect(askForPush("en-US", load)).resolves.toBeUndefined();
  expect(reported).toHaveBeenCalledWith(expect.any(Error), { name: "push_register", code: "E_PERMISSIONS" });
});
