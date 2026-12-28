// Money (MESITA-6381, the twin of web-business offers-switch.test.ts): a
// switch saves at once and never twice blind; cash is marked only at the
// amount shown. Under the MVP test rule: unwanted money writes.
import { EdgeError } from "@/lib/edge";

import type { PaymentSettings } from "./api";
import { afterReceive, attempt, OFFER_KEYS, PAY_BILL_KEY, payBillSwitch, refused, saveSwitch } from "./rules";

const settings = (over: PaymentSettings = {}): PaymentSettings => ({ voucher_200: false, ...over });
const NO_ANSWER = { ok: false as const, error: "No answer.", code: null };
const INTERNAL = { ok: false as const, error: "Something went wrong.", code: "internal" };

function door(...answers: ({ ok: true; data: PaymentSettings } | { ok: false; error: string; code: string | null })[]) {
  let calls = 0;
  const save = async () => answers[Math.min(calls++, answers.length - 1)];
  return { save, calls: () => calls };
}

const edgeError = (kind: "refusal" | "network" | "server", code: string) =>
  new EdgeError({ message: "x", fn: "business-payment-set", kind, retry: "safe", code, status: null, body: {}, requestId: null });

describe("the offer switches", () => {
  it("are the three vouchers, Small, Medium and Big (MESITA-8093); Pay Bill is its own key", () => {
    expect([...OFFER_KEYS]).toEqual(["voucher_200", "voucher_1000", "voucher_5000"]);
    expect(PAY_BILL_KEY).toBe("cash_payments");
  });

  it("takes what the server saved, with one call", async () => {
    const d = door({ ok: true, data: settings({ voucher_200: true }) });
    expect(await saveSwitch("voucher_200", true, d.save, async () => null)).toEqual({ ok: true, settings: settings({ voucher_200: true }) });
    expect(d.calls()).toBe(1);
  });

  it("leaves the switch on a refusal, and sends nothing more", async () => {
    const d = door({ ok: false, error: "Sign the agreement first.", code: "needs_contract" });
    let reads = 0;
    const out = await saveSwitch("voucher_200", true, d.save, async () => (reads++, { settings: settings() }));
    expect(out).toEqual({ ok: false, error: "Sign the agreement first." });
    expect([d.calls(), reads]).toEqual([1, 0]);
  });

  it("reads the server on an unknown outcome instead of turning the switch back", async () => {
    const d = door(NO_ANSWER);
    expect(await saveSwitch("voucher_200", true, d.save, async () => ({ settings: settings({ voucher_200: true }) }))).toEqual({ ok: true, settings: null });
    expect(d.calls()).toBe(1);
  });

  it("sends once more at most after an unknown outcome that did not save", async () => {
    const d = door(INTERNAL, INTERNAL, INTERNAL);
    expect(await saveSwitch("voucher_200", true, d.save, async () => ({ settings: settings() }))).toEqual({ ok: false, error: "Something went wrong." });
    expect(d.calls()).toBe(2);
  });

  it("never retries blind when the read itself got no answer", async () => {
    const d = door(NO_ANSWER, { ok: true, data: settings({ voucher_200: true }) });
    expect(await saveSwitch("voucher_200", true, d.save, async () => null)).toEqual({ ok: false, error: "No answer." });
    expect(d.calls()).toBe(1);
  });

  it("calls a refusal only what holds a code other than internal", () => {
    expect(refused({ code: "needs_contract" })).toBe(true);
    expect(refused({ code: "internal" })).toBe(false);
    expect(refused({ code: null })).toBe(false);
  });

  it("reads the phone's errors: a refusal keeps its code, no answer has none", async () => {
    expect(await attempt(Promise.reject(edgeError("refusal", "needs_contract")))).toEqual({ ok: false, error: "x", code: "needs_contract" });
    expect(await attempt(Promise.reject(edgeError("network", "network")))).toEqual({ ok: false, error: "x", code: null });
    expect(await attempt(Promise.reject(edgeError("server", "http_500")))).toEqual({ ok: false, error: "x", code: null });
  });
});

describe("cash Received", () => {
  it("drops the row on the server's yes", () => {
    expect(afterReceive({ ok: true })).toEqual({ drop: true, refetch: false, error: null });
  });

  it("reads the list again when the amount changed, and keeps the row", () => {
    expect(afterReceive({ ok: false, error: "x", code: "amount_changed" })).toEqual({ drop: false, refetch: true, error: "amount_changed" });
  });

  it("keeps the row and says the server's sentence on any other failure", () => {
    expect(afterReceive({ ok: false, error: "No answer.", code: null })).toEqual({ drop: false, refetch: false, error: "No answer." });
  });
});

describe("the Pay Bill switch", () => {
  const ON: PaymentSettings = { cash_payments: true };
  it("reads the owner's switch, and Off and locked under Mesita's", () => {
    expect(payBillSwitch(ON)).toEqual({ on: true, byMesita: false });
    expect(payBillSwitch({ ...ON, cash_payments: false })).toEqual({ on: false, byMesita: false });
    expect(payBillSwitch({ ...ON, admin_pay_off: true })).toEqual({ on: false, byMesita: true });
    expect(payBillSwitch({ ...ON, admin_vouchers_off: true })).toEqual({ on: true, byMesita: false });
  });
});
