// MESITA-5647: a bill opened before Mesita switched Pay Bill off
// (place_settings.admin_pay_off, MESITA-5557) keeps the screen it had. The
// switch stops a bill being opened (payBillOff); the server still takes the
// payment of one that is already open, so its poll does not call cash
// unavailable. New bills stay refused.

import { assertEquals } from "jsr:@std/assert@1";
import type { SupabaseClient } from "jsr:@supabase/supabase-js@2";
import type { PaymentSettings } from "../business/payments-settings.ts";
import { moneyState } from "../wallet/money-state.ts";
import { billRefusal, payBillOff } from "./pay-bill-refusals.ts";
import { openBillCashOk, pollGuestTab } from "./tab-poll.ts";
import { readGuestPayment } from "./payment-poll.ts";
import { fakeAdmin } from "../testing/fake-admin.ts";

const OWNER: PaymentSettings = {
  stripe_payments: true,
  pay_cards: true,
  prepayments: true,
  loyalty_cards: false,
  cash_payments: true,
  // No column since MESITA-6514: settingsFromRow always answers it Off.
  voucher_welcome: false,
  voucher_200: true,
  voucher_1000: true,
  voucher_5000: true,
  bids: true,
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

// MESITA-6165: whose tab a poll may read and reissue the QR of.
const BILL = "00000000-0000-4000-8000-000000006166";

Deno.test("pollGuestTab: another guest's bill, or one never accepted, answers 404 not_found and reissues no token", async () => {
  for (const row of [{ consumer_id: "other", tender: "cash" }, { consumer_id: "me", tender: null }, null]) {
    const fake = fakeAdmin({
      rpc: () => ({ data: { ok: true } }),
      table: (op) => op.table === "pay_bills" ? { data: row && { id: BILL, status: "accepted", deadline_at: "2099-01-01T00:00:00Z", ...row } } : { data: [] },
    });
    const res = await pollGuestTab(fake.client, { id: "me" }, { tabId: BILL, remint: true });
    const body = await res.json() as Record<string, unknown>;
    assertEquals([res.status, body.code], [404, "not_found"]);
    assertEquals(fake.rpcs.length, 0);
  }
});

Deno.test("readGuestPayment: a payment that is not the guest's answers 404 gone", async () => {
  const fake = fakeAdmin({ rpc: () => ({ data: null }), table: () => ({ data: null }) });
  const res = await readGuestPayment(fake.client, { id: "me" }, "pay-1");
  const body = await res.json() as Record<string, unknown>;
  assertEquals([res.status, body.code], [404, "gone"]);
  // The read is scoped to the guest in the query itself.
  assertEquals(fake.ops.find((o) => o.table === "wallet_payments")?.filters.consumer_id, "me");
});
