// MESITA-7124: ending a Merchant account from the two doors. The money is the
// database's (commerce_terminate.test.sql); here, who reaches it, with what
// amount, and what a guest is owed afterwards.

import { assertEquals } from "jsr:@std/assert@1";
import type { SupabaseClient } from "jsr:@supabase/supabase-js@2";

import { commerceNoticeEvent } from "./commerce-notices.ts";
import { type CommerceActor, handleCommerceTerminate, settleFirst } from "./commerce-terminate.ts";
import type { StripeCall } from "../integrations/stripe/stripe.ts";
import { fakeAdmin } from "../testing/fake-admin.ts";
import type { PayoutRow } from "../payouts/payout.ts";
import { lockedByPlace, withLocked } from "../wallet/locked-credit.ts";
import { balancesOf } from "../wallet/wallet.ts";
import { withPins } from "../wallet/loyalty-cards.ts";
import { unpaidRefundWarning } from "../consumers/close-guard.ts";

const id = (n: number) => `00000000-0000-4000-8000-00000000000${n}`;
const PLACE = id(1);
const ACCOUNT = id(2);
const STATE = { ok: true, commerce_account_id: ACCOUNT, number: 1, status: "open", currency: "mxn", owed_cents: 44000, guests: 2, signed: true, terminated_note: "staff words" };
const OWNER: CommerceActor = { id: id(3), role: "owner", note: null };
const STAFF: CommerceActor = { id: id(4), role: "staff", note: "They asked" };
const END = { place_id: PLACE, action: "terminate", commerce_account_id: ACCOUNT, expected_cents: 44000 };

function fake(terminate: () => { data: unknown; error: { code?: string; message: string } | null }) {
  const calls: { fn: string; args: Record<string, unknown> }[] = [];
  const admin = {
    rpc: (fn: string, args: Record<string, unknown>) => {
      calls.push({ fn, args });
      return Promise.resolve(fn === "commerce_account_state" ? { data: STATE, error: null } : terminate());
    },
  } as unknown as SupabaseClient;
  return { admin, ends: () => calls.filter((c) => c.fn === "commerce_account_terminate").map((c) => c.args) };
}

Deno.test("a preview ends nothing, and the owner never reads the staff note", async () => {
  const f = fake(() => ({ data: null, error: null }));
  const res = await handleCommerceTerminate(f.admin, OWNER, { place_id: PLACE, action: "preview" }, "t");
  const body = await res.json();
  assertEquals([res.status, body.account.owed_cents, body.account.can_end, body.account.terminated_note], [200, 44000, true, null]);
  assertEquals(f.ends(), []);
});

Deno.test("an end needs the confirmed amount, and staff a note", async () => {
  const f = fake(() => ({ data: { ok: true, already: true, status: "payment_due", owed_cents: 44000 }, error: null }));
  for (const expected_cents of [undefined, null, "44000", -1, 1.5]) {
    assertEquals((await handleCommerceTerminate(f.admin, OWNER, { ...END, expected_cents }, "t")).status, 400);
  }
  assertEquals((await handleCommerceTerminate(f.admin, { ...STAFF, note: null }, END, "t")).status, 400);
  assertEquals(f.ends(), []);

  assertEquals((await handleCommerceTerminate(f.admin, OWNER, END, "t")).status, 200);
  assertEquals(f.ends().map((a) => [a.p_expected_cents, a.p_by, a.p_role, a.p_note]), [[44000, OWNER.id, "owner", null]]);
});

Deno.test("a moved amount is refused with the new one; a deadlock is tried once more", async () => {
  const moved = fake(() => ({ data: { ok: false, code: "amount_changed", owed_cents: 45000, currency: "mxn" }, error: null }));
  const res = await handleCommerceTerminate(moved.admin, OWNER, END, "t");
  const body = await res.json();
  assertEquals([res.status, body.ok, body.code, body.owed_cents], [409, false, "amount_changed", 45000]);

  let n = 0;
  const locked = fake(() =>
    n++ === 0
      ? { data: null, error: { code: "40P01", message: "deadlock detected" } }
      : { data: { ok: true, already: true, status: "payment_due", owed_cents: 44000 }, error: null });
  assertEquals((await handleCommerceTerminate(locked.admin, STAFF, END, "t")).status, 200);
  assertEquals(locked.ends().length, 2);
});

Deno.test("a Quick Checkout payment Stripe already took is credited before the end; one Stripe cannot read stops nothing", async () => {
  const quick = (n: number) => ({ id: id(n), paid_by: "quick_checkout", status: "open", voucher: "voucher_200", amount_cents: 20000, currency: "mxn", livemode: false, stripe_account_id: "acct_1", stripe_checkout_session_id: `cs_${n}`, created_at: "2026-12-28T18:00:00Z" });
  const db = fakeAdmin({
    table: (op) => {
      if (op.table !== "wallet_purchases" || op.kind !== "select") return { data: op.single ? null : [] };
      if (!op.single) return { data: op.filters.commerce_account_id === ACCOUNT ? [quick(5), quick(6)] : [] };
      return { data: op.columns?.startsWith("id, paid_by") ? quick(op.filters.id === id(5) ? 5 : 6) : null };
    },
    rpc: (name) => ({ data: name === "wallet_quick_settle" ? { ok: true, outcome: "credited" } : null }),
  });
  const stripe: StripeCall = (_m, path) =>
    path === "checkout/sessions/cs_5" ? Promise.reject(new Error("down")) : Promise.resolve(
      path !== "checkout/sessions/cs_6" ? {} : {
        id: "cs_6", metadata: { purchase_id: id(6) }, amount_total: 20000, currency: "mxn", livemode: false, status: "complete", payment_status: "paid",
        payment_intent: { id: "pi_6", latest_charge: { id: "ch_6", created: 1_800_000_000, amount: 20000, currency: "mxn", amount_refunded: 0, disputed: false } },
      },
    );
  await settleFirst(db.client, stripe, false, ACCOUNT);
  assertEquals(db.rpcs.filter((c) => c.name === "wallet_quick_settle").map((c) => c.args.p_purchase_id), [id(6)]);
});

Deno.test("locked credit sits beside the balances, never in them", () => {
  const row = (n: number, place: string, amount_cents: number, at = "2026-12-16T00:00:00Z", status: PayoutRow["status"] | null = null, not_recovered_at: string | null = null) => ({
    refund_id: id(n),
    place_id: place,
    amount_cents,
    currency: "mxn",
    ended_at: at,
    not_recovered_at,
    payout: status ? { status } as PayoutRow : null,
  });
  const locked = lockedByPlace([
    row(91, PLACE, 19000),
    row(92, PLACE, 1000, "2026-12-15T00:00:00Z", "needs_bank"),
    row(93, id(5), 500, undefined, null, "2026-12-17T00:00:00Z"),
    row(94, id(6), 0),
    // Money on its way or paid is not locked any more.
    row(95, id(6), 700, undefined, "sending"),
    row(96, id(6), 700, undefined, "posted"),
  ]);
  const balances = withPins(
    balancesOf([{ place_id: PLACE, kind: "prepay", amount_cents: 19000, currency: "mxn", created_at: "2026-12-01T00:00:00Z" }], Date.now(), new Map(), new Map(), new Map([[`${PLACE}:mxn`, { available_cents: 0, pending_cents: 0 }]])),
    [],
    "mxn",
  );
  assertEquals(withLocked(balances, locked).map((b) => [b.place_id, b.balance_cents, b.locked]), [
    [PLACE, 0, { amount_cents: 20000, since: "2026-12-15T00:00:00Z", refund_ids: [id(91), id(92)], not_recovered: false }],
    [id(5), 0, { amount_cents: 500, since: "2026-12-16T00:00:00Z", refund_ids: [id(93)], not_recovered: true }],
  ]);
  assertEquals(unpaidRefundWarning(locked).refund_ids, [id(91), id(92), id(93)]);
  assertEquals(unpaidRefundWarning(locked).refunds, [{ currency: "MXN", amount_cents: 20500 }]);
});

Deno.test("a notice is a push only for a kind it knows, and carries no amount", () => {
  const row = { id: id(7), consumer_id: id(8), kind: "credit_locked", payload: { key: id(9), place_id: PLACE, place_name: "Probe", amount_cents: 19000 } };
  const event = commerceNoticeEvent(row);
  assertEquals(event?.message("en"), {
    title: "Probe",
    body: "Your credit is locked. Mesita pays you when the restaurant pays Mesita.",
    data: { kind: "credit_locked", place_id: PLACE, refund_id: id(9) },
  });
  assertEquals(commerceNoticeEvent({ ...row, kind: "credit_arrived" }), null);
});
