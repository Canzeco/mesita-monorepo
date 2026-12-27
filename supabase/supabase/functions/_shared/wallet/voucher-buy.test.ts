// MESITA-6199 (money): buyVoucher, the voucher charge path, answered by a
// fake admin client and a fake Stripe (global fetch). Three branches that
// refuse before any money moves: a replayed request_id naming another place
// answers 409 in_progress; a card the guest does not own answers 404
// card_not_found; a stale expected price answers 409 price_changed with no
// Stripe call at all.

import { assertEquals } from "jsr:@std/assert@1";
import type { SupabaseClient } from "jsr:@supabase/supabase-js@2";
import { buyVoucher } from "./voucher-buy.ts";

const GUEST = "00000000-0000-4000-8000-000000006199";
const PLACE = "00000000-0000-4000-8000-000000016199";
const OTHER_PLACE = "00000000-0000-4000-8000-000000026199";
const REQUEST = "00000000-0000-4000-8000-000000036199";

type Tables = Record<string, unknown>;

/** `from(table)` answers one stored value per table, whatever the filters;
 *  rpc answers a guest with no credit. Every touch is recorded. */
function fakeAdmin(tables: Tables, touched: string[]) {
  const admin = {
    from(table: string) {
      touched.push(table);
      const value = tables[table] ?? null;
      const chain = {
        select: () => chain,
        eq: () => chain,
        in: () => chain,
        neq: () => chain,
        gt: () => chain,
        is: () => chain,
        not: () => chain,
        order: () => chain,
        limit: () => chain,
        maybeSingle: () => Promise.resolve({ data: Array.isArray(value) ? value[0] ?? null : value, error: null }),
        single: () => Promise.resolve({ data: Array.isArray(value) ? value[0] ?? null : value, error: null }),
        then: (ok: (v: { data: unknown; error: null }) => unknown) =>
          Promise.resolve({ data: Array.isArray(value) ? value : value ? [value] : [], error: null }).then(ok),
      };
      return chain;
    },
    rpc: (fn: string) => {
      touched.push(`rpc:${fn}`);
      return Promise.resolve({
        data: fn === "wallet_balance" ? [{ available_cents: 0, pending_cents: 0, held_cents: 0, spendable_cents: 0 }] : null,
        error: null,
      });
    },
  };
  // deno-lint-ignore no-explicit-any
  return admin as any as SupabaseClient;
}

const PLACE_ROW = { id: PLACE, name: "Probe", state: "active", currency: "mxn", boost_tier: 0, profile_photo: null };
const SETTINGS = { voucher_200: true, prepayments: true, pay_cards: true, loyalty_cards: true };
const ACCOUNT = {
  place_id: PLACE, stripe_account_id: "acct_6199", livemode: false, account_country: "MX", charges_enabled: true,
  details_submitted: true, payouts_enabled: true, requirements_due: [], disabled_reason: null,
};

/** Runs `fn` with a test Stripe key; Stripe's HTTP is answered here and every
 *  call counted. `customerOf` is the customer a payment method belongs to. */
async function withStripe(customerOf: string | null, fn: (stripeCalls: string[]) => Promise<void>) {
  const env = ["PAYMENTS_STRIPE_MODE", "STRIPE_SECRET_KEY_TEST"].map((k) => [k, Deno.env.get(k)] as const);
  const realFetch = globalThis.fetch;
  const stripeCalls: string[] = [];
  Deno.env.delete("PAYMENTS_STRIPE_MODE");
  Deno.env.set("STRIPE_SECRET_KEY_TEST", "sk_test_voucher_buy");
  globalThis.fetch = ((input: string | URL | Request) => {
    stripeCalls.push(String(input));
    return Promise.resolve(new Response(JSON.stringify({ id: "pm_x", type: "card", customer: customerOf }), { status: 200 }));
  }) as typeof fetch;
  try {
    await fn(stripeCalls);
  } finally {
    globalThis.fetch = realFetch;
    for (const [k, v] of env) v === undefined ? Deno.env.delete(k) : Deno.env.set(k, v);
  }
}

const buy = (admin: SupabaseClient, over: { express?: boolean; expected?: { price_cents: number; credit_cents: number } } = {}) =>
  buyVoucher(admin, GUEST, {
    placeId: PLACE,
    requestId: REQUEST,
    items: [{ voucher: "voucher_200", qty: 1, expected: over.expected }],
    origin: null,
    express: over.express ?? false,
    cardPmId: "pm_x",
  });

Deno.test("buyVoucher: a replayed request_id for another place answers 409 in_progress, no Stripe call", async () => {
  await withStripe(null, async (stripeCalls) => {
    const touched: string[] = [];
    const admin = fakeAdmin({
      places: PLACE_ROW,
      app_config: { money_config: null },
      // The first tap's row: another place, express.
      wallet_purchases: {
        id: "p-1", voucher: "voucher_200", place_id: OTHER_PLACE, currency: "mxn", status: "opening",
        stripe_checkout_session_id: null, pay_source: "express",
      },
    }, touched);
    const res = await buy(admin, { express: true });
    assertEquals(res.status, 409);
    assertEquals((await res.json()).code, "in_progress");
    assertEquals(stripeCalls, []);
  });
});

Deno.test("buyVoucher: a card the guest does not own answers 404 card_not_found, no charge", async () => {
  // The payment method belongs to another customer than the guest's.
  await withStripe("cus_someone_else", async (stripeCalls) => {
    const touched: string[] = [];
    const admin = fakeAdmin({
      places: PLACE_ROW,
      app_config: { money_config: null },
      consumer_stripe_customers: { stripe_customer: "cus_guest" },
      wallet_purchases: {
        id: "p-1", voucher: "voucher_200", place_id: PLACE, currency: "mxn", status: "opening",
        stripe_checkout_session_id: null, pay_source: "card",
      },
    }, touched);
    const res = await buy(admin);
    assertEquals(res.status, 404);
    assertEquals((await res.json()).code, "card_not_found");
    // Only the payment-method read: nothing was charged or created.
    assertEquals(stripeCalls.length, 1);
    assertEquals(stripeCalls[0].includes("payment_methods/pm_x"), true);
  });
});

Deno.test("buyVoucher: a stale expected price answers 409 price_changed with today's lines, before any Stripe call", async () => {
  await withStripe("cus_guest", async (stripeCalls) => {
    const touched: string[] = [];
    const admin = fakeAdmin({
      places: PLACE_ROW,
      app_config: { money_config: null },
      place_settings: SETTINGS,
      place_payment_accounts: ACCOUNT,
      // No purchase row under this request_id: a first tap.
      wallet_purchases: null,
    }, touched);
    const res = await buy(admin, { expected: { price_cents: 1, credit_cents: 1 } });
    assertEquals(res.status, 409);
    const body = await res.json();
    assertEquals(body.code, "price_changed");
    assertEquals(body.lines.length, 1);
    assertEquals(body.lines[0].voucher, "voucher_200");
    assertEquals(body.lines[0].price_cents > 1, true);
    assertEquals(stripeCalls, []);
    // No slot was taken and no row opened.
    assertEquals(touched.includes("rpc:limit_take"), false);
  });
});

// MESITA-8078 (auth, money): the web sells only where it is switched on, and
// a web purchase and a phone one never finish each other.
const buyWeb = (admin: SupabaseClient) =>
  buyVoucher(admin, GUEST, {
    placeId: PLACE,
    requestId: REQUEST,
    items: [{ voucher: "voucher_200", qty: 1 }],
    origin: null,
    express: true,
    cardPmId: "",
    channel: "web",
  });

Deno.test("buyVoucher web: a place that is not switched on answers 404 not_available; no row, no limit slot, no Stripe call", async () => {
  await withStripe(null, async (stripeCalls) => {
    for (const config of [
      { money_config: null },
      { money_config: null, feature_flags: { place_web_buy: true }, web_places: [OTHER_PLACE] },
      { money_config: null, feature_flags: { place_web_pay: true }, web_places: [PLACE] },
      { money_config: null, feature_flags: {}, web_places: [PLACE] },
    ]) {
      const touched: string[] = [];
      const res = await buyWeb(fakeAdmin({ places: PLACE_ROW, app_config: config, wallet_purchases: null }, touched));
      assertEquals(res.status, 404);
      assertEquals((await res.json()).code, "not_available");
      assertEquals(touched.filter((t) => t.startsWith("rpc:")), []);
    }
    assertEquals(stripeCalls, []);
  });
});

Deno.test("buyVoucher web: a request id that is a phone purchase's answers 409 in_progress, and a phone tap never finishes a web purchase", async () => {
  await withStripe(null, async (stripeCalls) => {
    const open = { id: "p-1", voucher: "voucher_200", place_id: PLACE, currency: "mxn", status: "open", stripe_checkout_session_id: null, stripe_payment_intent_id: "pi_1", pay_source: "express" };
    const on = { money_config: null, feature_flags: { place_web_buy: true }, web_places: [PLACE] };
    const web = await buyWeb(fakeAdmin({ places: PLACE_ROW, app_config: on, wallet_purchases: { ...open, channel: null } }, []));
    assertEquals([web.status, (await web.json()).code], [409, "in_progress"]);
    const phone = await buy(fakeAdmin({ places: PLACE_ROW, app_config: on, wallet_purchases: { ...open, channel: "web" } }, []), { express: true });
    assertEquals([phone.status, (await phone.json()).code], [409, "in_progress"]);
    assertEquals(stripeCalls, []);
  });
});
