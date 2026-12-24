import en from "@/lib/i18n/locales/en.json";
import esMX from "@/lib/i18n/locales/es-MX.json";

import { mayPay, PAY_UNKNOWN, payCheckFrom, payTruthView, type PayCheck, type PayTruth } from "./pay-truth";

// MESITA-7728: money. The guard between the server's answer about a payment
// and what the screen says and offers. A state it gets wrong shows a guest
// who was charged a button that pays again.

const TRUTHS: PayTruth[] = ["confirmed", "charged", "not_charged", "unknown"];

test("the server's four states are read as they are", () => {
  expect(payCheckFrom({ payment: "confirmed", can_finish: false, can_buy_again: false })).toEqual({ truth: "confirmed", canFinish: false, canBuyAgain: false });
  expect(payCheckFrom({ payment: "charged" })).toEqual({ truth: "charged", canFinish: false, canBuyAgain: false });
  expect(payCheckFrom({ payment: "not_charged", can_finish: true, can_buy_again: false })).toEqual({ truth: "not_charged", canFinish: true, canBuyAgain: false });
  expect(payCheckFrom({ payment: "not_charged", can_finish: false, can_buy_again: true })).toEqual({ truth: "not_charged", canFinish: false, canBuyAgain: true });
  expect(payCheckFrom({ payment: "unknown" })).toEqual(PAY_UNKNOWN);
});

test("no answer, a broken one or a state this build does not know is unknown: it never throws", () => {
  for (const odd of [undefined, null, "", 0, "paid", [], {}, { payment: null }, { payment: "refunded" }, { payment: 7 }, { payment: {} }, { status: "odd" }, { status: null }]) {
    expect(payCheckFrom(odd)).toEqual(PAY_UNKNOWN);
  }
});

test("a pay button is never earned outside not_charged, whatever the answer claims", () => {
  for (const payment of ["confirmed", "charged", "unknown", "odd"]) {
    const check = payCheckFrom({ payment, can_finish: true, can_buy_again: true });
    expect([check.canFinish, check.canBuyAgain]).toEqual([false, false]);
    for (const holds of [true, false]) expect(mayPay(payTruthView(check, holds).next)).toBe(false);
  }
});

test("a purchase that can be finished never offers a second one beside it", () => {
  expect(payCheckFrom({ payment: "not_charged", can_finish: true, can_buy_again: true })).toEqual({ truth: "not_charged", canFinish: true, canBuyAgain: false });
});

test("only true opens a button: a truthy value does not", () => {
  for (const yes of ["true", 1, {}, "yes"]) {
    expect(payCheckFrom({ payment: "not_charged", can_finish: yes, can_buy_again: yes })).toEqual({ truth: "not_charged", canFinish: false, canBuyAgain: false });
  }
});

test("an older server's status alone: paid is confirmed, failed and expired took nothing, the rest is unknown", () => {
  expect(payCheckFrom({ status: "paid" }).truth).toBe("confirmed");
  expect(payCheckFrom({ status: "failed" })).toEqual({ truth: "not_charged", canFinish: false, canBuyAgain: false });
  expect(payCheckFrom({ status: "expired" })).toEqual({ truth: "not_charged", canFinish: false, canBuyAgain: false });
  expect(payCheckFrom({ status: "requires_action" })).toEqual({ truth: "not_charged", canFinish: true, canBuyAgain: false });
  expect(payCheckFrom({ status: "processing" })).toEqual(PAY_UNKNOWN);
  expect(payCheckFrom({ status: "unknown" })).toEqual(PAY_UNKNOWN);
});

test("unknown says Mesita is checking and offers only a read", () => {
  for (const holds of [true, false]) {
    const view = payTruthView(PAY_UNKNOWN, holds);
    expect(view).toEqual({ title: "pay.truth.unknownTitle", line: "pay.truth.unknownLine", next: "check_again", watch: true, over: false });
  }
  expect(en.pay.truth.unknownTitle).toBe("Mesita is checking");
});

test("each state has its own text, and what it may offer", () => {
  const view = (check: PayCheck, holds = true) => payTruthView(check, holds);
  expect(view({ truth: "confirmed", canFinish: false, canBuyAgain: false })).toMatchObject({ title: "pay.truth.confirmedTitle", next: "none", over: true, watch: false });
  expect(view({ truth: "charged", canFinish: false, canBuyAgain: false })).toMatchObject({ title: "pay.truth.chargedTitle", next: "check_again", over: false, watch: true });
  expect(view({ truth: "not_charged", canFinish: false, canBuyAgain: true })).toMatchObject({ line: "pay.truth.notChargedLine", next: "buy_again", over: true });
  expect(view({ truth: "not_charged", canFinish: false, canBuyAgain: false })).toMatchObject({ line: "pay.truth.notChargedLine", next: "none", over: true });
  expect(view({ truth: "not_charged", canFinish: true, canBuyAgain: false })).toMatchObject({ line: "pay.truth.unfinishedLine", next: "finish", over: false });
  // The app was closed: the request id is gone, so nothing is finished here.
  expect(view({ truth: "not_charged", canFinish: true, canBuyAgain: false }, false)).toMatchObject({ line: "pay.truth.unfinishedGoneLine", next: "check_again", over: false });
});

test("every text the guard names exists in English and in Spanish", () => {
  const keys = new Set<string>();
  for (const truth of TRUTHS) {
    for (const canFinish of [true, false]) {
      for (const canBuyAgain of [true, false]) {
        for (const holds of [true, false]) {
          const view = payTruthView({ truth, canFinish, canBuyAgain }, holds);
          keys.add(view.title).add(view.line);
        }
      }
    }
  }
  for (const key of keys) {
    const name = key.replace("pay.truth.", "") as keyof typeof en.pay.truth;
    expect(en.pay.truth[name]).toBeTruthy();
    expect(esMX.pay.truth[name]).toBeTruthy();
  }
});
