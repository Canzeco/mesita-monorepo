// MESITA-5558 (Genesis A6): no refunds on vouchers. Only Mesita staff refund
// a voucher purchase; the place's owner is refused and nothing is refunded.
// MESITA-5649: the refusal keys on the code `staff_only`; its sentence is
// configuration, in English and Spanish. Every test here calls the code.
import { assert, assertEquals } from "jsr:@std/assert@1";
import type { SupabaseClient } from "jsr:@supabase/supabase-js@2";
import { handleOwnerRefund, handleRefund, type OwnerRefundInput, refuseOwnerPurchaseRefund, refuseSpentCredit } from "./refund-handler.ts";
import { CHECKOUT_COPY_DEFAULTS, checkoutCopyLang } from "./checkout-copy.ts";
import type { PurchaseRow } from "./money-admin.ts";

Deno.test("an owner or an editor is refused a voucher purchase refund", async () => {
  for (const role of ["owner", "editor"] as const) {
    const res = refuseOwnerPurchaseRefund("purchase", role);
    assert(res, `${role} is refused`);
    assertEquals(res.status, 403);
    const body = await res.json();
    assertEquals(body.ok, false);
    assertEquals(body.code, "staff_only");
  }
});

Deno.test("Mesita staff still refund a voucher purchase", () => {
  assertEquals(refuseOwnerPurchaseRefund("purchase", "superadmin"), null);
});

Deno.test("a payment refund keeps its own rule for every role", () => {
  for (const role of ["owner", "editor", "superadmin"] as const) {
    assertEquals(refuseOwnerPurchaseRefund("payment", role), null);
  }
});

Deno.test("the refusal's language: lang, else Accept-Language's first, else English", () => {
  assertEquals(checkoutCopyLang("es"), "es");
  assertEquals(checkoutCopyLang("es-MX"), "es");
  assertEquals(checkoutCopyLang("en", "es-MX,es;q=0.9"), "en");
  assertEquals(checkoutCopyLang(undefined, "es-MX,es;q=0.9,en;q=0.8"), "es");
  assertEquals(checkoutCopyLang(undefined, "en-US,es;q=0.9"), "en");
  assertEquals(checkoutCopyLang("fr", "pt-BR"), "en");
  assertEquals(checkoutCopyLang(7, null), "en");
});

// ── The handler, called as an owner and as staff ────────────────────────────

type Call = { fn: string; args?: unknown };

const PLACE = "11111111-1111-4111-8111-111111111111";
const PURCHASE: PurchaseRow = {
  id: "22222222-2222-4222-8222-222222222222", consumer_id: "c-1", place_id: PLACE, amount_cents: 20000, bonus_cents: 2000,
  refunded_cents: 0, application_fee_cents: 0, fee_collected: "invoice", stripe_account_id: "acct_place",
  stripe_payment_intent_id: "pi_1", voucher: "voucher_200", status: "paid", paid_at: "2026-12-01T00:00:00Z", livemode: false,
  currency: "mxn", created_at: "2026-12-01T00:00:00Z",
};

/** app_config and the wallet tables, every touch recorded. `refunded` is the
 *  purchase's stored refunded_cents: wallet_refund_purchase moves it up. */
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
          const chain = {
            eq: () => chain,
            order: () => chain,
            maybeSingle: () => Promise.resolve({ data: row, error: null }),
            // The basket read: this purchase alone on its PaymentIntent.
            then: (ok: (v: { data: unknown; error: null }) => unknown) => Promise.resolve({ data: [row], error: null }).then(ok),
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

const input = (over: Partial<OwnerRefundInput>): OwnerRefundInput => ({
  placeId: PLACE, role: "owner", kind: "purchase", id: PURCHASE.id, lang: "en", ...over,
});

Deno.test("handleOwnerRefund: an owner's voucher refund answers 403 staff_only and touches no money", async () => {
  await withStripe(async (stripeCalls) => {
    const calls: Call[] = [];
    const { admin } = fakeAdmin(calls);
    const res = await handleOwnerRefund({ admin, actor: "owner-1" }, input({ role: "owner" }));
    assertEquals(res.status, 403);
    const body = await res.json();
    assertEquals(body.ok, false);
    assertEquals(body.code, "staff_only");
    // Configuration is the only read: no wallet row, no write, no Stripe.
    assertEquals(calls.map((c) => c.fn), ["select:app_config"]);
    assertEquals(stripeCalls.length, 0);
  });
});

Deno.test("handleOwnerRefund: the refusal sentence is the configured one, in the owner's language", async () => {
  const saved = { checkout_copy: { staff_refund: { en: "Mesita makes voucher refunds.", es: "Mesita hace los reembolsos de vouchers." } } };
  const ask = async (lang: "en" | "es", config: unknown) => {
    const res = await handleOwnerRefund({ admin: fakeAdmin([], config).admin, actor: "owner-1" }, input({ lang }));
    assertEquals(res.status, 403);
    const body = await res.json();
    assertEquals(body.code, "staff_only");
    return body.error as string;
  };
  assertEquals(await ask("es", saved), "Mesita hace los reembolsos de vouchers.");
  assertEquals(await ask("en", saved), "Mesita makes voucher refunds.");
  // Nothing saved: the default, in each language.
  assertEquals(await ask("es", null), CHECKOUT_COPY_DEFAULTS.staff_refund.es);
  assertEquals(await ask("en", { buying_paused: true }), CHECKOUT_COPY_DEFAULTS.staff_refund.en);
});

Deno.test("handleOwnerRefund: two owner calls at once are both refused and nothing is refunded", async () => {
  await withStripe(async (stripeCalls) => {
    const calls: Call[] = [];
    const { admin, state } = fakeAdmin(calls);
    const answers = await Promise.all([1, 2].map(() => handleOwnerRefund({ admin, actor: "owner-1" }, input({}))));
    for (const res of answers) {
      assertEquals(res.status, 403);
      assertEquals((await res.json()).code, "staff_only");
    }
    assertEquals(calls.filter((c) => c.fn !== "select:app_config"), []);
    assertEquals(stripeCalls.length, 0);
    assertEquals(state.refunded, 0);
  });
});

Deno.test("handleOwnerRefund: Mesita staff refund the voucher purchase, once at Stripe and once in the ledger", async () => {
  await withStripe(async (stripeCalls) => {
    const calls: Call[] = [];
    const { admin, state } = fakeAdmin(calls);
    const res = await handleOwnerRefund({ admin, actor: "staff-1" }, input({ role: "superadmin" }));
    assertEquals(res.status, 200);
    assertEquals(await res.json(), { ok: true, card_refunded_cents: 20000, credit_refunded_cents: 0, status: "refunded" });
    // One Stripe refund, keyed by its attempt row; the ledger moved by the same amount.
    assertEquals(stripeCalls, [{ url: "https://api.stripe.com/v1/refunds", key: `refund:${PURCHASE.id}:20000:0` }]);
    const attempt = calls.find((c) => c.fn === "wallet_refund_begin");
    assertEquals(attempt?.args, {
      p_purchase_id: PURCHASE.id, p_payment_id: null, p_amount_cents: 20000, p_target_cents: 20000, p_created_by: "staff-1", p_check_spent: false,
    });
    assertEquals(calls.find((c) => c.fn === "wallet_refund_purchase")?.args, { p_purchase_id: PURCHASE.id, p_amount_refunded: 20000 });
    assertEquals(state.refunded, 20000);
    // Staff are never told staff_only, so configuration is not read for a
    // refusal. The one app_config read after the refund is the `realtime`
    // flag, before the place is told (MESITA-5806).
    const refundAt = calls.findIndex((c) => c.fn === "wallet_refund_purchase");
    assertEquals(calls.slice(0, refundAt).some((c) => c.fn === "select:app_config"), false);

    // Asked again, the refunded purchase has nothing left: no second Stripe call.
    const again = await handleOwnerRefund({ admin, actor: "staff-1" }, input({ role: "superadmin" }));
    assertEquals(again.status, 409);
    assertEquals((await again.json()).code, "nothing_to_refund");
    assertEquals(stripeCalls.length, 1);
  });
});

Deno.test("handleOwnerRefund: an owner's payment refund is not staff_only", async () => {
  // The fake holds no payment for this id at another place: the flow runs on
  // to the row read and answers from there, never 403 staff_only.
  const calls: Call[] = [];
  const { admin } = fakeAdmin(calls);
  const res = await handleOwnerRefund({ admin, actor: "owner-1" }, input({ kind: "payment", placeId: "33333333-3333-4333-8333-333333333333" }));
  assertEquals(res.status, 404);
  assertEquals((await res.json()).code, "gone");
  assertEquals(calls.map((c) => c.fn), ["select:wallet_payments"]);
});

// ── MESITA-6199: a repeated partial refund cannot refund twice ──────────────

const staffPartial = (admin: SupabaseClient, amountCents: number) =>
  handleOwnerRefund({ admin, actor: "staff-1" }, input({ role: "superadmin", amountCents }));

Deno.test("a double tap on one partial refund is one Stripe refund; the second is refund_in_progress", async () => {
  await withStripe(async (stripeCalls) => {
    const calls: Call[] = [];
    const { admin, state } = fakeAdmin(calls);
    const answers = await Promise.all([staffPartial(admin, 5000), staffPartial(admin, 5000)]);
    const bodies = await Promise.all(answers.map((r) => r.json()));
    assertEquals(answers.map((r) => r.status).sort(), [200, 409]);
    assertEquals(bodies.map((b) => b.code ?? "ok").sort(), ["ok", "refund_in_progress"]);
    assertEquals(stripeCalls.length, 1);
    assertEquals(stripeCalls[0].key, `refund:${PURCHASE.id}:5000:0`);
    assertEquals(calls.filter((c) => c.fn === "wallet_refund_purchase").length, 1);
    assertEquals(state.refunded, 5000);

    // The same amount asked after it landed is a new target (10000): a new key.
    const next = await staffPartial(admin, 5000);
    assertEquals(next.status, 200);
    assertEquals(stripeCalls.map((c) => c.key), [`refund:${PURCHASE.id}:5000:0`, `refund:${PURCHASE.id}:10000:0`]);
    assertEquals(state.refunded, 10000);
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
    const failed = await staffPartial(admin, 5000);
    assertEquals(failed.status, 502);
    assertEquals((await failed.json()).code, "refund_failed");
    const retried = await staffPartial(admin, 5000);
    assertEquals(retried.status, 200);
    assertEquals(keys, [`refund:${PURCHASE.id}:5000:0`, `refund:${PURCHASE.id}:5000:1`]);
  } finally {
    globalThis.fetch = realFetch;
    for (const [k, v] of env) v === undefined ? Deno.env.delete(k) : Deno.env.set(k, v);
  }
});

// ── MESITA-6199: the admin refund's two refusals ────────────────────────────

/** wallet_entries and wallet_balance for refuseSpentCredit: the guest was
 *  credited `owed` by this purchase and holds `available` at the place. */
function ledgerAdmin(owed: number, available: number, pending = 0) {
  const admin = {
    from(table: string) {
      const rows = table === "wallet_entries" ? [{ kind: "voucher", amount_cents: owed }] : [{ ...PURCHASE, stripe_payment_intent_id: null }];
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
    const res = await handleRefund({ admin, actor: "admin-1" }, { kind: "purchase", id: PURCHASE.id }, {
      stripeUpFront: true,
      otherModeError: "That row belongs to the other Stripe mode",
      refuse: () => Promise.resolve(null),
      holdSpentCredit: true,
      reply: (r) => Response.json(r, { status: r.ok ? 200 : 409 }),
    });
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
    const res = await handleRefund({ admin, actor: "admin-1" }, { kind: "purchase", id: PURCHASE.id }, {
      stripeUpFront: true,
      otherModeError: "That row belongs to the other Stripe mode",
      refuse: () => Promise.resolve(null),
      reply: (r) => Response.json(r),
    });
    assertEquals(res.status, 409);
    const body = await res.json();
    assertEquals([body.code, body.error], ["not_configured", "That row belongs to the other Stripe mode"]);
    assertEquals(stripeCalls.length, 0);
    assertEquals(calls.some((c) => c.fn === "wallet_refund_begin"), false);
  });
});
