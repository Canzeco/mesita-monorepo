// Money (MESITA-5134): the rates are Mesita's, fixed for every place; each
// offer (Welcome, Small, Medium, Big; Cashback off since MESITA-5145) is its own switch, one key a
// call, and no number on this page can be edited. The retired cashback door
// has no caller. Under the MVP test rule: unwanted money writes.
// MESITA-6029: the panel's decisions live in @/lib/offers-switch and are
// tested there as functions, never as the panel's source text.
import { readFileSync } from "node:fs";
import { join } from "node:path";
import { describe, expect, it } from "vitest";
import { OFFER_KEYS, PAY_BILL_KEY, payBillSwitch } from "@/lib/offers-state";
import { afterReceive, refused, saveSwitch } from "@/lib/offers-switch";
import type { PaymentSettings } from "@/lib/business-api";

const API = readFileSync(join(__dirname, "../../../../../lib/business-api.ts"), "utf8");

const settings = (over: Partial<Record<string, boolean>> = {}) => ({ voucher_200: false, ...over }) as unknown as PaymentSettings;
const NO_ANSWER = { ok: false as const, error: "No answer.", code: null };
const INTERNAL = { ok: false as const, error: "Something went wrong.", code: "internal" };

/** A fake one-key door: answers in order, counting calls. */
function door(...answers: ({ ok: true; data: PaymentSettings } | { ok: false; error: string; code: string | null })[]) {
  let calls = 0;
  const save = async () => answers[Math.min(calls++, answers.length - 1)];
  return { save, calls: () => calls };
}

describe("the offer switches", () => {
  it("are the four vouchers, each its own key; cashback is no switch", () => {
    expect([...OFFER_KEYS]).toEqual(["voucher_welcome", "voucher_200", "voucher_1000", "voucher_5000"]);
    expect(OFFER_KEYS as readonly string[]).not.toContain("loyalty_cards");
    expect(API).not.toContain('key: "offers"');
  });

  it("has no caller of the retired cashback door", () => {
    expect(API).not.toMatch(/set-cashback/);
    expect(API).not.toContain("setPlaceCashback");
  });

  it("takes what the server saved, with one call", async () => {
    const d = door({ ok: true, data: settings({ voucher_200: true }) });
    const out = await saveSwitch("voucher_200", true, d.save, async () => null);
    expect(out).toEqual({ ok: true, settings: settings({ voucher_200: true }) });
    expect(d.calls()).toBe(1);
  });

  it("leaves the switch where it was on a refusal, and sends nothing more", async () => {
    const d = door({ ok: false, error: "Sign the agreement first.", code: "needs_contract" });
    let reads = 0;
    const out = await saveSwitch("voucher_200", true, d.save, async () => (reads++, { settings: settings() }));
    expect(out).toEqual({ ok: false, error: "Sign the agreement first." });
    expect(d.calls()).toBe(1);
    expect(reads).toBe(0);
  });

  it("reads the server on an unknown outcome instead of turning the switch back", async () => {
    // No answer, but the server did save it: no second write.
    const d = door(NO_ANSWER);
    const out = await saveSwitch("voucher_200", true, d.save, async () => ({ settings: settings({ voucher_200: true }) }));
    expect(out).toEqual({ ok: true, settings: null });
    expect(d.calls()).toBe(1);
  });

  it("sends once more at most after an unknown outcome that did not save", async () => {
    const d = door(INTERNAL, INTERNAL, INTERNAL);
    const out = await saveSwitch("voucher_200", true, d.save, async () => ({ settings: settings() }));
    expect(out).toEqual({ ok: false, error: "Something went wrong." });
    expect(d.calls()).toBe(2);
  });

  it("retries once and takes the second answer", async () => {
    const d = door(NO_ANSWER, { ok: true, data: settings({ voucher_200: true }) });
    const out = await saveSwitch("voucher_200", true, d.save, async () => ({ settings: settings() }));
    expect(out).toEqual({ ok: true, settings: settings({ voucher_200: true }) });
    expect(d.calls()).toBe(2);
  });

  it("never retries blind when the read itself got no answer", async () => {
    const d = door(NO_ANSWER, { ok: true, data: settings({ voucher_200: true }) });
    const out = await saveSwitch("voucher_200", true, d.save, async () => null);
    expect(out).toEqual({ ok: false, error: "No answer." });
    expect(d.calls()).toBe(1);
  });

  it("calls a refusal only what holds a code other than internal", () => {
    expect(refused({ code: "needs_contract" })).toBe(true);
    expect(refused({ code: "internal" })).toBe(false);
    expect(refused({ code: null })).toBe(false);
    expect(refused({})).toBe(false);
  });
});

// MESITA-6029: a cash row marked Received is dropped only on the server's yes;
// a changed amount reads the list again so the new amount is what is marked.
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

// MESITA-5605 (Pato, 2026-12-04: "Pay Bill is switchable per place"): one
// switch on Visit Checkout, stored in `cash_payments`, under Mesita's
// `admin_pay_off`. Live config: an unwanted write.
describe("the Pay Bill switch", () => {
  const ON = { cash_payments: true } as PaymentSettings;

  it("is the one stored key, apart from the offers", () => {
    expect(PAY_BILL_KEY).toBe("cash_payments");
    expect(OFFER_KEYS as readonly string[]).not.toContain(PAY_BILL_KEY);
  });

  it("reads the owner's switch, and Off and locked under Mesita's", () => {
    expect(payBillSwitch(ON)).toEqual({ on: true, byMesita: false });
    expect(payBillSwitch({ ...ON, cash_payments: false })).toEqual({ on: false, byMesita: false });
    expect(payBillSwitch({ ...ON, admin_pay_off: true })).toEqual({ on: false, byMesita: true });
    expect(payBillSwitch({ ...ON, admin_pay_off: false })).toEqual({ on: true, byMesita: false });
    // Mesita's voucher switch is another one.
    expect(payBillSwitch({ ...ON, admin_vouchers_off: true })).toEqual({ on: true, byMesita: false });
  });
});
