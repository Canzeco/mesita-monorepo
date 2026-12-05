// MESITA-5647: a bill opened before Mesita switched Pay Bill off
// (place_settings.admin_pay_off, MESITA-5557) keeps the screen it had. The
// switch stops a bill being opened (payBillOff); the server still takes the
// payment of one that is already open, so its poll does not call cash
// unavailable. New bills stay refused.

import { assertEquals } from "jsr:@std/assert@1";
import type { SupabaseClient } from "jsr:@supabase/supabase-js@2";
import type { PaymentSettings } from "../business/payments.ts";
import { moneyState } from "../wallet/money-state.ts";
import { billRefusal, payBillOff } from "./pay-bill.ts";
import { openBillCashOk } from "./tab-poll.ts";

const OWNER: PaymentSettings = {
  stripe_payments: true,
  pay_cards: true,
  prepayments: true,
  loyalty_cards: false,
  cash_payments: true,
  voucher_welcome: true,
  voucher_200: true,
  voucher_1000: true,
  voucher_5000: true,
  guest_check: false,
};

Deno.test("open bill: Mesita's Pay Bill switch does not make its poll read cash unavailable", () => {
  assertEquals(openBillCashOk(OWNER), true);
  assertEquals(openBillCashOk({ ...OWNER, admin_pay_off: true }), true);
  assertEquals(openBillCashOk({ ...OWNER, admin_pay_off: false }), true);
  // Mesita's vouchers switch is not its business either.
  assertEquals(openBillCashOk({ ...OWNER, admin_vouchers_off: true, admin_pay_off: true }), true);
});

Deno.test("open bill: the owner's Cash Payments switch still decides", () => {
  assertEquals(openBillCashOk({ ...OWNER, cash_payments: false }), false);
  assertEquals(openBillCashOk({ ...OWNER, cash_payments: false, admin_pay_off: true }), false);
});

Deno.test("new bills stay refused: the place read says no way to pay, and the open gate answers pay_off", async () => {
  const stopped = moneyState({ ...OWNER, admin_pay_off: true }, { charges_enabled: true }, { spendable_cents: 500 });
  assertEquals([stopped.cash, stopped.pay], [false, "none"]);

  const admin = (row: Record<string, unknown> | null) =>
    ({
      from: () => ({
        select: () => ({ eq: () => ({ maybeSingle: () => Promise.resolve({ data: row, error: null }) }) }),
      }),
    }) as unknown as SupabaseClient;
  assertEquals(await payBillOff(admin({ admin_pay_off: true }), "p"), true);
  assertEquals(await payBillOff(admin({ admin_pay_off: false }), "p"), false);
  assertEquals(billRefusal({ code: "pay_off" }).status, 409);
});
