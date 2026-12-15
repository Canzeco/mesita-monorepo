// MESITA-6064 (Genesis A6.5): refunds are Mesita staff's alone. The shared
// refund flow behind admin-payment-refund is tested here, with the options
// that function passes, the concurrent and retried cases included; the
// place-facing door is gone (refund-door.test.ts).
import { assertEquals } from "jsr:@std/assert@1";
import type { SupabaseClient } from "jsr:@supabase/supabase-js@2";
import { adminRefundReply, handleRefund, refuseSpentCredit } from "./refund-handler.ts";
import type { PurchaseRow } from "./money-admin.ts";

type Call = { fn: string; args?: unknown };

const PLACE = "11111111-1111-4111-8111-111111111111";
const PURCHASE: PurchaseRow = {
  id: "22222222-2222-4222-8222-222222222222", consumer_id: "c-1", place_id: PLACE, amount_cents: 20000, bonus_cents: 2000,
  refunded_cents: 0, application_fee_cents: 0, fee_collected: "invoice", stripe_account_id: "acct_place",
  stripe_payment_intent_id: "pi_1", voucher: "voucher_200", status: "paid", paid_at: "2026-12-01T00:00:00Z", livemode: false,
  currency: "mxn", created_at: "2026-12-01T00:00:00Z",
};

/** app_config and the wallet tables, every touch recorded. `refunded` is the
 *  purchase's stored refunded_cents: wallet_refund_purchase moves it up. The
 *  guest still holds all the credit the purchase gave (22000), so
 *  refuseSpentCredit lets the refund through. */
function fakeAdmin(calls: Call[], moneyConfig: unknown = null, rowOver: Partial<PurchaseRow> = {}) {
  const state = { refunded: 0 };
  let attempts = 0;
  // wallet_refund_begin as the migration writes it: one pending or done
  // attempt per (row, target); a failed one frees the target and counts as a try.
  const attemptStatus = new Map<string, { key: string; status: string }>();
  const admin = {
    from(table: string) {
      return {
        select() {
          calls.push({ fn: `select:${table}` });
          const row = table === "app_config" ? { money_config: moneyConfig } : { ...PURCHASE, ...rowOver, refunded_cents: state.refunded };
          // The basket read: this purchase alone on its PaymentIntent.
          const rows = table === "wallet_entries"
            ? [{ kind: "voucher", amount_cents: PURCHASE.amount_cents + PURCHASE.bonus_cents }]
            : table === "wallet_payments"
            ? []
            : [row];
          const chain = {
            eq: () => chain,
            in: () => chain,
            order: () => chain,
            maybeSingle: () => Promise.resolve({ data: row, error: null }),
            then: (ok: (v: { data: unknown; error: null }) => unknown) => Promise.resolve({ data: rows, error: null }).then(ok),
          };
          return chain;
        },
        insert(args: unknown) {
          calls.push({ fn: `insert:${table}`, args });
          const id = `att-${++attempts}`;
          return { select: () => ({ single: () => Promise.resolve({ data: { id }, error: null }) }) };
        },
        update(args: unknown) {
          calls.push({ fn: `update:${table}`, args });
          return {
            eq: (_col: string, id: string) => {
              const a = attemptStatus.get(id);
              if (a && table === "wallet_refund_attempts") a.status = String((args as { status?: string }).status);
              return Promise.resolve({ error: null });
            },
          };
        },
      };
    },
    rpc(fn: string, args: Record<string, unknown>) {
      calls.push({ fn, args });
      if (fn === "wallet_balance") {
        return Promise.resolve({ data: [{ available_cents: PURCHASE.amount_cents + PURCHASE.bonus_cents, pending_cents: 0 }], error: null });
      }
      if (fn === "wallet_refund_purchase") state.refunded = Math.max(state.refunded, Number(args.p_amount_refunded));
      if (fn === "wallet_refund_begin") {
        const key = `${args.p_purchase_id ?? args.p_payment_id}:${args.p_target_cents}`;
        const same = [...attemptStatus.values()].filter((a) => a.key === key);
        if (same.some((a) => a.status === "pending" || a.status === "done")) {
          return Promise.resolve({ data: { ok: false, code: "refund_in_progress" }, error: null });
        }
        const id = `att-${++attempts}`;
        attemptStatus.set(id, { key, status: "pending" });
        return Promise.resolve({ data: { ok: true, attempt_id: id, tries: same.length }, error: null });
      }
      return Promise.resolve({ data: { ok: true, status: "refunded" }, error: null });
    },
  };
  // deno-lint-ignore no-explicit-any
  return { admin: admin as any as SupabaseClient, state };
}

/** Runs `fn` with a test Stripe key and Stripe's HTTP answered here. */
async function withStripe(fn: (stripeCalls: Array<{ url: string; key: string | null }>) => Promise<void>) {
  const env = ["PAYMENTS_STRIPE_MODE", "STRIPE_SECRET_KEY_TEST"].map((k) => [k, Deno.env.get(k)] as const);
  const realFetch = globalThis.fetch;
  const stripeCalls: Array<{ url: string; key: string | null }> = [];
  Deno.env.delete("PAYMENTS_STRIPE_MODE");
  Deno.env.set("STRIPE_SECRET_KEY_TEST", "sk_test_refund_handler");
  globalThis.fetch = ((input: string | URL | Request, init?: RequestInit) => {
    const headers = new Headers(init?.headers);
    stripeCalls.push({ url: String(input), key: headers.get("Idempotency-Key") });
    return Promise.resolve(new Response(JSON.stringify({ id: `re_${stripeCalls.length}` }), { status: 200 }));
  }) as typeof fetch;
  try {
    await fn(stripeCalls);
  } finally {
    globalThis.fetch = realFetch;
    for (const [k, v] of env) v === undefined ? Deno.env.delete(k) : Deno.env.set(k, v);
  }
}

// ── MESITA-6199: a repeated refund cannot refund twice ──────────────────────

/** admin-payment-refund's own call: the options its index.ts passes. */
const adminRefund = (admin: SupabaseClient) =>
  handleRefund({ admin, actor: "admin-1" }, { kind: "purchase", id: PURCHASE.id }, {
    refuse: refuseSpentCredit(admin, "purchase"),
    catchUnknownAs: "[admin-payment-refund]",
    reply: adminRefundReply("purchase", PURCHASE.id, "admin-1"),
  });

Deno.test("a double tap on one refund is one Stripe refund; the second is refund_in_progress", async () => {
  await withStripe(async (stripeCalls) => {
    const calls: Call[] = [];
    const { admin, state } = fakeAdmin(calls);
    const answers = await Promise.all([adminRefund(admin), adminRefund(admin)]);
    const bodies = await Promise.all(answers.map((r) => r.json()));
    assertEquals(answers.map((r) => r.status).sort(), [200, 409]);
    assertEquals(bodies.map((b) => b.code ?? "ok").sort(), ["ok", "refund_in_progress"]);
    assertEquals(stripeCalls.length, 1);
    assertEquals(stripeCalls[0].key, `refund:${PURCHASE.id}:20000:0`);
    assertEquals(calls.filter((c) => c.fn === "wallet_refund_purchase").length, 1);
    assertEquals(state.refunded, 20000);
    // The claim re-checks the spent credit under the guest's wallet lock (MESITA-6199).
    assertEquals(calls.filter((c) => c.fn === "wallet_refund_begin").map((c) => (c.args as { p_check_spent: boolean }).p_check_spent), [true, true]);

    // Asked again after it landed: nothing is left, and Stripe is not asked.
    const next = await adminRefund(admin);
    assertEquals(next.status, 409);
    assertEquals((await next.json()).code, "nothing_to_refund");
    assertEquals(stripeCalls.length, 1);
    assertEquals(state.refunded, 20000);
  });
});

Deno.test("a refund Stripe refused frees its target; the retry has a new key and goes through", async () => {
  const env = ["PAYMENTS_STRIPE_MODE", "STRIPE_SECRET_KEY_TEST"].map((k) => [k, Deno.env.get(k)] as const);
  const realFetch = globalThis.fetch;
  const keys: Array<string | null> = [];
  Deno.env.delete("PAYMENTS_STRIPE_MODE");
  Deno.env.set("STRIPE_SECRET_KEY_TEST", "sk_test_refund_handler");
  globalThis.fetch = ((_url: string | URL | Request, init?: RequestInit) => {
    keys.push(new Headers(init?.headers).get("Idempotency-Key"));
    return Promise.resolve(
      keys.length === 1
        ? new Response(JSON.stringify({ error: { code: "charge_disputed", type: "invalid_request_error", message: "no" } }), { status: 400 })
        : new Response(JSON.stringify({ id: "re_2" }), { status: 200 }),
    );
  }) as typeof fetch;
  try {
    const { admin } = fakeAdmin([]);
    const failed = await adminRefund(admin);
    assertEquals(failed.status, 502);
    assertEquals((await failed.json()).code, "refund_failed");
    const retried = await adminRefund(admin);
    assertEquals(retried.status, 200);
    assertEquals(keys, [`refund:${PURCHASE.id}:20000:0`, `refund:${PURCHASE.id}:20000:1`]);
  } finally {
    globalThis.fetch = realFetch;
    for (const [k, v] of env) v === undefined ? Deno.env.delete(k) : Deno.env.set(k, v);
  }
});

// ── MESITA-6199: the admin refund's two refusals ────────────────────────────

/** wallet_entries and wallet_balance for refuseSpentCredit: the guest was
 *  credited `owed` by this purchase and holds `available` at the place. */
function ledgerAdmin(owed: number, available: number, pending = 0, billHeld = 0) {
  const admin = {
    from(table: string) {
      const rows = table === "wallet_entries"
        ? [{ kind: "voucher", amount_cents: owed }]
        : table === "wallet_payments"
        ? (billHeld > 0 ? [{ credit_cents: billHeld }] : [])
        : [{ ...PURCHASE, stripe_payment_intent_id: null }];
      const chain = {
        eq: () => chain,
        in: () => chain,
        order: () => chain,
        then: (ok: (v: { data: unknown; error: null }) => unknown) => Promise.resolve({ data: rows, error: null }).then(ok),
      };
      return { select: () => chain };
    },
    rpc: (fn: string) => Promise.resolve({ data: fn === "wallet_balance" ? [{ available_cents: available, pending_cents: pending }] : null, error: null }),
  };
  // deno-lint-ignore no-explicit-any
  return admin as any as SupabaseClient;
}

Deno.test("admin refund: credit the guest spent is refused 409 credit_spent with the amount, and Stripe is never called", async () => {
  await withStripe(async (stripeCalls) => {
    const row = { ...PURCHASE, stripe_payment_intent_id: null } as unknown as Parameters<ReturnType<typeof refuseSpentCredit>>[0];
    const res = await refuseSpentCredit(ledgerAdmin(20000, 5000), "purchase")(row);
    assertEquals(res?.status, 409);
    const body = await res!.json();
    assertEquals(body.code, "credit_spent");
    assertEquals(body.spent_cents, 15000);
    assertEquals(stripeCalls.length, 0);
    // Credit all still held: no refusal.
    assertEquals(await refuseSpentCredit(ledgerAdmin(20000, 20000), "purchase")(row), null);
    // MESITA-6602: an accepted bill holding all of it: refused, the held part counts as spent.
    const held = await refuseSpentCredit(ledgerAdmin(20000, 20000, 0, 20000), "purchase")(row);
    assertEquals(held?.status, 409);
    assertEquals((await held!.json()).spent_cents, 20000);
  });
});

Deno.test("admin refund: the claim under the wallet lock refuses credit_spent too, before Stripe", async () => {
  await withStripe(async (stripeCalls) => {
    const admin = fakeAdmin([]).admin;
    const rpc = admin.rpc.bind(admin);
    // deno-lint-ignore no-explicit-any
    (admin as any).rpc = (fn: string, args: Record<string, unknown>) =>
      fn === "wallet_refund_begin"
        ? Promise.resolve({ data: { ok: false, code: "credit_spent", spent_cents: 700, currency: "mxn" }, error: null })
        : rpc(fn, args);
    const res = await adminRefund(admin);
    assertEquals(res.status, 409);
    const body = await res.json();
    assertEquals([body.code, body.spent_cents, body.currency], ["credit_spent", 700, "mxn"]);
    assertEquals(stripeCalls.length, 0);
  });
});

Deno.test("admin refund: a row of the other Stripe mode answers 409 not_configured and nothing is asked of Stripe", async () => {
  await withStripe(async (stripeCalls) => {
    const calls: Call[] = [];
    const { admin } = fakeAdmin(calls, null, { livemode: true });
    const res = await adminRefund(admin);
    assertEquals(res.status, 409);
    const body = await res.json();
    assertEquals([body.code, body.error], ["not_configured", "That row belongs to the other Stripe mode"]);
    assertEquals(stripeCalls.length, 0);
    assertEquals(calls.some((c) => c.fn === "wallet_refund_begin"), false);
  });
});
