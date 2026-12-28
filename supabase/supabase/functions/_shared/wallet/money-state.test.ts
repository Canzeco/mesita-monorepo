// MESITA-3302 — moneyState, one outcome per case. It gates selling, so
// pinned under the money rule.

import { assertEquals } from "jsr:@std/assert@1";
import { type MoneySettings, moneyState, OFF_SALE_VOUCHERS } from "./money-state.ts";

const off: MoneySettings = {
  voucher_200: false,
  voucher_1000: false,
  voucher_5000: false,
};
const allOn: MoneySettings = {
  loyalty_cards: true,
  cash_payments: true,
  voucher_200: true,
  voucher_1000: true,
  voucher_5000: true,
};
const can = { charges_enabled: true };
const cannot = { charges_enabled: false };

Deno.test("a switch on with charges_enabled sells: Small, Medium and Big (MESITA-8092)", () => {
  const s = moneyState(allOn, can, null);
  assertEquals(s.sell, ["voucher_200", "voucher_1000", "voucher_5000"]);
  assertEquals(s.unavailable, {});
  assertEquals(s.preview_voucher, "voucher_5000");
  // Medium follows its own switch, like the other two: alone it sells, lights the mark and is the preview.
  const only = moneyState({ ...off, prepayments: true, voucher_1000: true }, can, null);
  assertEquals([only.sell, only.unavailable.voucher_1000, only.vouchers_on_sale, only.mesita_pay, only.preview_voucher], [["voucher_1000"], undefined, true, true, "voucher_1000"]);
  const none = moneyState({ ...off, voucher_1000: false }, can, null);
  assertEquals([none.sell, none.unavailable.voucher_1000, none.vouchers_on_sale, none.mesita_pay, none.preview_voucher], [[], "off", false, false, null]);
  // No voucher is off sale.
  assertEquals(OFF_SALE_VOUCHERS.size, 0);
});

Deno.test("App Prepayments Off (MESITA-3597) sells no voucher, whatever the voucher switches read; absent reads on", () => {
  const s = moneyState({ ...allOn, prepayments: false }, can, null);
  assertEquals(s.sell, []);
  assertEquals(s.unavailable.voucher_200, "off");
  assertEquals(moneyState({ ...allOn, prepayments: true }, can, null).sell.length, 3);
});

Deno.test("a switch on without charges_enabled sells nothing and says the account is missing", () => {
  const s = moneyState(allOn, cannot, null);
  assertEquals(s.sell, []);
  assertEquals(s.unavailable.voucher_200, "needs_account");
  assertEquals(moneyState(allOn, null, null).unavailable.voucher_5000, "needs_account");
});

Deno.test("a switch off is off, whatever the account", () => {
  const s = moneyState(off, can, null);
  assertEquals(s.sell, []);
  assertEquals(s.unavailable.voucher_200, "off");
});

Deno.test("Pay by phone off (MESITA-3396) drops card pay, never the vouchers", () => {
  const noCards = { ...allOn, pay_cards: false };
  assertEquals(moneyState(noCards, can, { spendable_cents: 100 }).pay, "credit");
  assertEquals(moneyState(noCards, can, null).pay, "none");
  assertEquals(moneyState(noCards, can, null).sell, ["voucher_200", "voucher_1000", "voucher_5000"]);
  // Absent reads on: a reader from before the column is unchanged.
  assertEquals(moneyState(allOn, can, { spendable_cents: 100 }).pay, "both");
});

Deno.test("credit is the place's debt (MESITA-3408): every switch off, no account, credit still spends", () => {
  const everythingOff = { ...off, pay_cards: false };
  assertEquals(moneyState(everythingOff, null, { spendable_cents: 100 }).pay, "credit");
  assertEquals(moneyState(everythingOff, can, { spendable_cents: 100 }).pay, "credit");
});

Deno.test("cash (MESITA-3589, MESITA-4485): Cash Payments is the switch", () => {
  const cash = { ...off, cash_payments: true };
  assertEquals(moneyState(cash, null, null).cash, true);
  assertEquals(moneyState({ ...cash, cash_payments: false }, null, null).cash, false);
});

Deno.test("each voucher is its own switch: Cashback (loyalty_cards) never gates it (MESITA-5134)", () => {
  const noCashback = moneyState({ ...allOn, loyalty_cards: false }, can, null);
  assertEquals(noCashback.sell.includes("voucher_200"), true);
  assertEquals(noCashback.vouchers_on_sale, true);
  assertEquals(moneyState({ ...off, loyalty_cards: true }, can, null).vouchers_on_sale, false, "Cashback alone sells no voucher");
  assertEquals(moneyState({ ...off, prepayments: true, voucher_5000: true }, can, null).preview_voucher, "voucher_5000");
});

Deno.test("Loyalty Cards Off never stops a guest spending what they hold", () => {
  const nothing = { ...off, pay_cards: false };
  assertEquals(moneyState(nothing, null, { spendable_cents: 500 }).pay, "credit");
  assertEquals(moneyState(nothing, null, { spendable_cents: 500 }).loyalty_cards, false);
});

Deno.test("the green mark (MESITA-3408): on when a guest can buy a voucher; card bill pay is gone (MESITA-4708)", () => {
  // Pay by phone on with a charging account no longer lights it: no card for a bill.
  assertEquals(moneyState(off, can, null).mesita_pay, false);
  // A sellable voucher lights it, even with Pay by phone off.
  assertEquals(moneyState({ ...off, loyalty_cards: true, voucher_200: true, pay_cards: false }, can, null).mesita_pay, true);
  // Pay by phone off and nothing selling: off.
  assertEquals(moneyState({ ...off, loyalty_cards: true, pay_cards: false }, can, null).mesita_pay, false);
  // Medium (voucher_5000) sells again (MESITA-4056): its switch alone lights it.
  assertEquals(moneyState({ ...off, loyalty_cards: true, pay_cards: false, voucher_5000: true }, can, null).mesita_pay, true);
  // No account: no mark.
  assertEquals(moneyState(allOn, null, null).mesita_pay, false);
  assertEquals(moneyState(allOn, cannot, null).mesita_pay, false);
});

Deno.test("pay: both with a balance and an account, credit with a balance only, card with an account only, else none", () => {
  assertEquals(moneyState(off, can, { spendable_cents: 100 }).pay, "both");
  assertEquals(moneyState(off, cannot, { spendable_cents: 100 }).pay, "credit");
  assertEquals(moneyState(off, can, { spendable_cents: 0 }).pay, "card");
  assertEquals(moneyState(off, can, null).pay, "card");
  assertEquals(moneyState(off, null, null).pay, "none");
});

Deno.test("Mesita's vouchers switch (MESITA-5557) is above the owner's: every voucher reads off, whatever the switches and the account; clearing it returns the owner's", () => {
  const stopped = moneyState({ ...allOn, admin_vouchers_off: true }, can, { spendable_cents: 500 });
  assertEquals(stopped.sell, []);
  assertEquals(stopped.unavailable, { voucher_200: "off", voucher_1000: "off", voucher_5000: "off" });
  assertEquals(stopped.mesita_pay, false);
  assertEquals(stopped.vouchers_on_sale, false);
  assertEquals(stopped.preview_voucher, null);
  // It is the vouchers' switch alone: the bill is still paid here.
  assertEquals(stopped.cash, true);
  assertEquals(stopped.pay, "both");
  // Cleared (false, or the column absent): exactly the owner's own settings.
  for (const cleared of [{ ...allOn, admin_vouchers_off: false }, allOn]) {
    assertEquals(moneyState(cleared, can, null), moneyState(allOn, can, null));
  }
  assertEquals(moneyState({ ...allOn, voucher_200: false, admin_vouchers_off: false }, can, null).sell, ["voucher_1000", "voucher_5000"]);
});

Deno.test("the owner's Pay Bill switch off (MESITA-5908): a guest holding credit is not offered a credit Pay; absent reads on, as the bill-open gate", () => {
  // Credit held, no account: was "credit" while the owner's switch was off.
  const held = { spendable_cents: 500 };
  assertEquals(moneyState({ ...allOn, cash_payments: false }, cannot, held).pay, "none");
  assertEquals(moneyState({ ...allOn, cash_payments: false }, can, held).pay, "none");
  assertEquals(moneyState({ ...allOn, cash_payments: false }, can, null).pay, "none");
  // The switch on, or the column absent: the guest pays with credit.
  assertEquals(moneyState({ ...allOn, cash_payments: true }, cannot, held).pay, "credit");
  assertEquals(moneyState(off, cannot, held).pay, "credit");
  // Vouchers are not its business.
  assertEquals(moneyState({ ...allOn, cash_payments: false }, can, held).sell.length, 3);
});

Deno.test("Mesita's Pay Bill switch (MESITA-5557): no way to pay here, cash and credit included; vouchers are not its business", () => {
  const stopped = moneyState({ ...allOn, admin_pay_off: true }, can, { spendable_cents: 500 });
  assertEquals(stopped.pay, "none");
  assertEquals(stopped.cash, false);
  assertEquals(stopped.sell, ["voucher_200", "voucher_1000", "voucher_5000"]);
  assertEquals(moneyState({ ...allOn, admin_pay_off: false }, can, { spendable_cents: 500 }), moneyState(allOn, can, { spendable_cents: 500 }));
  // Both set: nothing sells and nothing is paid.
  const closed = moneyState({ ...allOn, admin_vouchers_off: true, admin_pay_off: true }, can, { spendable_cents: 500 });
  assertEquals([closed.sell, closed.pay, closed.cash, closed.vouchers_on_sale], [[], "none", false, false]);
});
