import { assertEquals } from "jsr:@std/assert@1";
import { readBillAnswer } from "./pay-bill-input.ts";

const bill_id = "00000000-0000-4000-8000-000000008096";
const code = (b: Record<string, unknown>) => {
  const r = readBillAnswer({ bill_id, ...b });
  return r.ok ? "ok" : r.code;
};

Deno.test("no card pays a bill (MESITA-8096): every card answer is refused before anything runs", () => {
  assertEquals(code({ action: "accept", version: 1, tender: "card", card_pm_id: "pm_1" }), "card_off");
  assertEquals(code({ action: "accept", version: 1, tender: "card", card_pm_id: "pm_1", use_credits: false }), "card_off");
  assertEquals(code({ action: "other_way" }), "card_off");
  // Any other tender is not an answer either: the body never names how it pays.
  assertEquals(code({ action: "accept", version: 1, tender: "apple_pay" }), "bad_request");
  assertEquals(code({ action: "accept", version: 1 }), "ok");
});

Deno.test("credits are used unless the guest switched them off", () => {
  const used = (use_credits: unknown) => {
    const r = readBillAnswer({ bill_id, action: "accept", version: 1, use_credits });
    return r.ok ? r.useCredits : r.code;
  };
  assertEquals([used(undefined), used(true), used(false), used("no")], [true, true, false, "bad_request"]);
});

Deno.test("the credits on the guest's screen are the most a Pay spends; anything but whole cents is refused", () => {
  const max = (max_credit_cents: unknown) => {
    const r = readBillAnswer({ bill_id, action: "accept", version: 1, max_credit_cents });
    return r.ok ? r.maxCreditCents : r.code;
  };
  assertEquals([max(undefined), max(0), max(22000)], [null, 0, 22000]);
  assertEquals([max(-1), max(1.5), max("22000")], ["bad_request", "bad_request", "bad_request"]);
});
