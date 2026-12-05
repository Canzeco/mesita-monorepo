import { registerPush } from "@/lib/push";
import { report } from "@/lib/report";

import { askForPush, forgetSentPush, syncPush } from "./push";

jest.mock("@/lib/push", () => ({ registerPush: jest.fn(async () => undefined) }));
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
  register.mockReset().mockResolvedValue(undefined);
  reported.mockReset();
  forgetSentPush();
});

test("a phone that already allows notifications registers on launch, without asking", async () => {
  const { n, load } = phone(true);
  await syncPush("en-US", load);
  expect(n.requestPermissionsAsync).not.toHaveBeenCalled();
  expect(register).toHaveBeenCalledWith("ExponentPushToken[a]");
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
  expect(register).toHaveBeenCalledWith("ExponentPushToken[a]");
});
