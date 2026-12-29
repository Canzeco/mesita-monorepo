// MESITA-8110 (money): a visitor with no account starts a purchase. Off by
// default; every gate comes before a slot, a row or Stripe; what Stripe is
// asked for is exact and carries no secret; and nobody is ever sent to a
// payment page whose purchase does not name it.

import { assert, assertEquals } from "jsr:@std/assert@1";
import type { LimitSubject } from "../core/limits.ts";
import { type StripeCall, StripeError } from "../integrations/stripe/stripe.ts";
import { fakeAdmin, type FakeOp, type FakeResult } from "../testing/fake-admin.ts";
import { startQuick } from "./quick-start.ts";
import { hashBrowserKey } from "./voucher-link.ts";

const PLACE = "00000000-0000-4000-8000-0000000a8110";
const ID = "00000000-0000-4000-8000-000000008110";
const EARLIER = "00000000-0000-4000-8000-000000008109";
const REQUEST = "00000000-0000-4000-8000-0000000b8110";
const ACCT = "acct_place_8110";
const SECRET = "service-key-for-tests";
const BROWSER = "b".repeat(43);
const NOW = Date.parse("2026-12-28T18:00:00Z");
const FLAG = { quick_checkout: true };

const BODY = {
  place_id: PLACE,
  voucher: "voucher_200",
  expected: { price_cents: 20000, credit_cents: 21000 },
  request_id: REQUEST,
  browser_key: BROWSER,
  language: "es",
  source: "google",
  return_url: "https://mesita.ai/place/uno/buy",
};

const ROW = {
  id: ID,
  place_id: PLACE,
  paid_by: "quick_checkout",
  status: "opening",
  paid_at: null as string | null,
  voucher: "voucher_200",
  amount_cents: 20000,
  bonus_cents: 1000,
  currency: "mxn",
  livemode: false,
  stripe_account_id: ACCT,
  stripe_checkout_session_id: null as string | null,
  application_fee_cents: 1000,
  fee_collected: null,
  created_at: new Date(NOW).toISOString(),
};

type Opts = {
  body?: Record<string, unknown>;
  flags?: Record<string, unknown>;
  places?: string[];
  payments?: boolean;
  collectFee?: boolean;
  mailReady?: boolean;
  address?: string | null;
  sells?: boolean;
  /** The purchase this request_id already has, and whose browser it is. */
  existing?: Record<string, unknown>;
  existingBrowser?: string;
  open?: FakeResult;
  limit?: Record<string, unknown>;
  /** Rows the "store the session" update changes. */
  stored?: number;
  earlier?: boolean;
  stripe?: (method: string, path: string) => Record<string, unknown>;
};

async function start(o: Opts = {}) {
  const calls: Array<{ method: string; path: string; params?: Record<string, unknown>; opts?: Record<string, unknown> }> = [];
  const stripe: StripeCall = (method, path, params, opts) => {
    calls.push({ method, path, params: params as Record<string, unknown> | undefined, opts: opts as Record<string, unknown> | undefined });
    try {
      return Promise.resolve(o.stripe?.(method, path) ?? { id: "cs_test_new", url: "https://checkout.stripe.com/c/new" });
    } catch (e) {
      return Promise.reject(e);
    }
  };
  let opened = false;
  const row: Record<string, unknown> = { ...ROW, ...o.existing };
  const table = (op: FakeOp): FakeResult => {
    switch (op.table) {
      case "app_config":
        return {
          data: {
            feature_flags: o.flags ?? FLAG,
            web_places: o.places ?? [PLACE],
            capabilities_config: { payments: o.payments ?? true },
            money_config: { collect_fee: o.collectFee ?? false },
          },
        };
      case "place_settings":
        return { data: { place_id: PLACE, stripe_payments: true, loyalty_cards: true, pay_cards: true, prepayments: true, voucher_200: o.sells ?? true, voucher_1000: true } };
      case "place_payment_accounts":
        return { data: { place_id: PLACE, stripe_account_id: ACCT, livemode: false, account_country: "MX", charges_enabled: true, details_submitted: true, payouts_enabled: true, requirements_due: [], disabled_reason: null, owner_confirmed: true } };
      case "voucher_links":
        return { data: { browser_hash: o.existingBrowser ?? browserHash } };
      case "wallet_purchases": {
        if (op.kind === "update" && o.stored !== 0) Object.assign(row, op.payload);
        if (op.kind === "update") return { data: Array.from({ length: o.stored ?? 1 }, () => ({ id: ID })) };
        if (op.filters.request_id) return { data: o.existing ? row : null };
        if (op.filters["voucher_links.browser_hash"]) return { data: o.earlier ? [{ id: EARLIER, stripe_account_id: ACCT, stripe_checkout_session_id: "cs_test_old" }] : [] };
        if (op.filters.id === EARLIER) return { data: { ...ROW, id: EARLIER, status: "open", stripe_checkout_session_id: "cs_test_old" } };
        if (op.filters.id === ID && (opened || o.existing)) return { data: row };
        return { data: op.single ? null : [] };
      }
    }
    if (op.table.startsWith("place")) return { data: op.single ? { id: PLACE, name: "Tacos Uno", state: "active", currency: "MXN", boost_tier: null, profile_photo: "https://img.example/p.jpg" } : [] };
    return { data: op.single ? null : [] };
  };
  const db = fakeAdmin({
    table,
    rpc: (name) => {
      if (name === "limit_take") return { data: o.limit ?? { ok: true, code: "ok", used: 1, max: 5 } };
      if (name === "wallet_quick_open") {
        const r = o.open ?? { data: { ok: true, purchase_id: ID } };
        opened = (r.data as { ok?: boolean } | null)?.ok === true;
        return r;
      }
      return { data: null };
    },
  });
  const res = await startQuick(
    { admin: db.client, secret: SECRET, stripe, livemode: false, mailReady: o.mailReady ?? true, now: () => NOW },
    { ...BODY, ...o.body },
    o.address === undefined ? "203.0.113.7" : o.address,
    (a) => Promise.resolve(`hash-of-${a.length}` as LimitSubject),
  );
  const body = await res.json();
  return {
    status: res.status,
    body,
    calls,
    db,
    names: db.rpcs.map((c) => c.name),
    opens: db.rpcs.filter((c) => c.name === "wallet_quick_open"),
    creates: calls.filter((c) => c.method === "POST" && c.path === "checkout/sessions"),
    givenBack: db.ops.filter((x) => x.table === "app_limit_takes" && x.kind === "delete").length,
  };
}
const browserHash = await hashBrowserKey(BROWSER);
const refusal = (r: { status: number; body: { code?: string } }) => [r.status, r.body.code];

Deno.test("open: one purchase, one session on the place's account, and its address", async () => {
  const r = await start();
  assertEquals([r.status, r.body.url, r.body.session_id], [200, "https://checkout.stripe.com/c/new", "cs_test_new"], JSON.stringify(r.body));
  assertEquals([r.body.price_cents, r.body.bonus_cents, r.body.credit_cents, r.body.test_mode], [20000, 1000, 21000, true]);
  assertEquals(r.opens.length, 1);
  const open = r.opens[0].args;
  assertEquals(open.p_lead, {
    place_id: PLACE,
    amount_cents: 20000,
    bonus_cents: 1000,
    currency: "mxn",
    livemode: false,
    stripe_account_id: ACCT,
    voucher: "voucher_200",
    application_fee_cents: 1000,
    request_id: REQUEST,
    pay_window_minutes: 35,
  });
  assertEquals([open.p_source, open.p_browser_hash, open.p_language], ["google", browserHash, "es"]);
  assertEquals([open.p_max_open, open.p_max_open_address], [10, 6]);
  assertEquals(r.givenBack, 0);
});

Deno.test("what Stripe is asked for, exactly; no secret in it", async () => {
  const r = await start();
  const metadata = {
    mesita_kind: "wallet_voucher",
    purchase_id: ID,
    place_id: PLACE,
    voucher: "voucher_200",
    amount_cents: "20000",
    bonus_cents: "1000",
    mesita_paid_by: "quick_checkout",
  };
  assertEquals(r.creates.length, 1);
  const { params, opts } = r.creates[0];
  const p = params as Record<string, unknown> & { line_items: Array<Record<string, unknown>> };
  assertEquals(opts, { stripeAccount: ACCT, idempotencyKey: `voucher-quick:${ID}` });
  assertEquals({ ...p, line_items: null, branding_settings: null, payment_intent_data: null }, {
    mode: "payment",
    payment_method_types: ["card"],
    line_items: null,
    allow_promotion_codes: false,
    adaptive_pricing: { enabled: false },
    payment_method_options: { card: { request_three_d_secure: "any" } },
    expires_at: NOW / 1000 + 31 * 60,
    locale: "es-419",
    branding_settings: null,
    success_url: "https://mesita.ai/v/ready?session_id={CHECKOUT_SESSION_ID}",
    cancel_url: BODY.return_url,
    metadata,
    payment_intent_data: null,
  });
  assertEquals(p.line_items.length, 1);
  assertEquals([p.line_items[0].quantity, (p.line_items[0].price_data as { unit_amount: number; currency: string }).unit_amount], [1, 20000]);
  // The fee switch is off, so the charge carries none.
  const pi = p.payment_intent_data as Record<string, unknown>;
  assertEquals([pi.metadata, "application_fee_amount" in pi], [metadata, false]);
  const sent = JSON.stringify(r.calls);
  for (const secret of [BROWSER, browserHash, String(r.opens[0].args.p_key_hash), String(r.opens[0].args.p_key_sealed), "203.0.113.7"]) assert(!sent.includes(secret));
});

Deno.test("with Mesita's fee switched on, the charge carries the 5% stored on the purchase", async () => {
  const r = await start({ collectFee: true });
  assertEquals((r.creates[0].params?.payment_intent_data as { application_fee_amount?: number }).application_fee_amount, 1000);
});

Deno.test("off, unlisted, no email sender, no address, not sold, or another price: no slot, no row, no Stripe", async () => {
  const cases: Array<[string, Opts, unknown[]]> = [
    ["flag off", { flags: {} }, [404, "not_available"]],
    ["another web flag", { flags: { place_web_buy: true, place_web_pay: true } }, [404, "not_available"]],
    ["place not listed", { places: [] }, [404, "not_available"]],
    ["payments off", { payments: false }, [404, "not_available"]],
    ["no email sender", { mailReady: false }, [503, "email_not_ready"]],
    ["no address", { address: null }, [400, "address_unknown"]],
    ["sales off", { sells: false }, [404, "not_available"]],
    ["another price", { body: { expected: { price_cents: 10000, credit_cents: 21000 } } }, [409, "price_changed"]],
    ["the Big voucher", { body: { voucher: "voucher_5000" } }, [400, "bad_body"]],
    ["another site", { body: { return_url: "https://evil.example/x" } }, [400, "bad_body"]],
    ["a short browser key", { body: { browser_key: "abc" } }, [400, "bad_body"]],
  ];
  for (const [why, o, want] of cases) {
    const r = await start(o);
    assertEquals(refusal(r), want, `${why}: ${JSON.stringify(r.body)}`);
    assertEquals([r.calls.length, r.names.includes("limit_take"), r.opens.length], [0, false, 0], why);
  }
});

Deno.test("too many tries from one address stops before the row; a refused opening gives its slot back", async () => {
  const slow = await start({ limit: { ok: false, code: "limit", max: 5, retry_at: "2026-12-28T19:00:00Z" } });
  assertEquals([...refusal(slow), slow.body.retry_at, slow.opens.length], [429, "slow_down", "2026-12-28T19:00:00Z", 0]);
  for (const [code, want] of [["quick_busy", [409, "quick_busy"]], ["address_busy", [429, "address_busy"]], ["request_used", [409, "request_used"]], ["place_cap", [409, "place_cap"]]] as const) {
    const r = await start({ open: { data: { ok: false, code } } });
    assertEquals(refusal(r), [...want], code);
    assertEquals([r.creates.length, r.givenBack], [0, 1], code);
  }
});

Deno.test("Stripe refuses: the purchase ends. Stripe is silent: the purchase waits for the retry", async () => {
  const fail = (e: Error) => (method: string, path: string) => {
    if (method === "POST" && path === "checkout/sessions") throw e;
    return {};
  };
  const ended = (r: Awaited<ReturnType<typeof start>>) => r.db.ops.some((o) => o.table === "wallet_purchases" && o.kind === "update" && (o.payload as { status?: string }).status === "failed");
  const no = await start({ stripe: fail(new StripeError("checkout/sessions", "invalid_request_error", "bad", 400, "no")) });
  assertEquals([...refusal(no), ended(no)], [502, "checkout_failed", true]);
  for (const e of [new Error("timeout"), new StripeError("checkout/sessions", "api_error", "", 500, "down"), new StripeError("checkout/sessions", "rate_limit_error", "rate_limit", 429, "slow")]) {
    const r = await start({ stripe: fail(e) });
    assertEquals([...refusal(r), ended(r)], [503, "stripe_unavailable", false]);
  }
});

Deno.test("a session the purchase could not store is closed, and its address is never answered", async () => {
  const r = await start({ stored: 0 });
  assertEquals(refusal(r), [503, "stripe_unavailable"]);
  assert(!JSON.stringify(r.body).includes("checkout.stripe.com"));
  assertEquals(r.calls.some((c) => c.path === "checkout/sessions/cs_test_new/expire"), true);
});

Deno.test("the same tap again answers its own open page, with no slot and no second purchase", async () => {
  const again = await start({
    existing: { status: "open", stripe_checkout_session_id: "cs_test_1" },
    flags: {}, // switched off meanwhile: what is open goes on
    stripe: () => ({ id: "cs_test_1", status: "open", url: "https://checkout.stripe.com/c/1" }),
  });
  assertEquals([again.status, again.body.url, again.names, again.creates.length], [200, "https://checkout.stripe.com/c/1", [], 0]);
  const paid = await start({ existing: { status: "credited", paid_at: "2026-12-28T18:05:00Z", stripe_checkout_session_id: "cs_test_1" } });
  assertEquals([...refusal(paid), paid.body.session_id, paid.calls.length], [409, "already_paid", "cs_test_1", 0]);
  const ended = await start({ existing: { status: "expired", stripe_checkout_session_id: "cs_test_1" } });
  assertEquals(refusal(ended), [409, "expired"]);
  // Another browser with the same request_id learns nothing.
  const other = await start({ existing: { status: "open", stripe_checkout_session_id: "cs_test_1" }, existingBrowser: "someone else" });
  assertEquals([...refusal(other), other.calls.length], [409, "request_used", 0]);
});

Deno.test("this browser's unfinished page is closed before a new one opens", async () => {
  const r = await start({
    earlier: true,
    stripe: (method, path) => {
      if (path === "checkout/sessions/cs_test_old") return { id: "cs_test_old", metadata: { purchase_id: EARLIER }, amount_total: 20000, currency: "mxn", livemode: false, status: "expired", payment_status: "unpaid" };
      return method === "POST" && path === "checkout/sessions" ? { id: "cs_test_new", url: "https://checkout.stripe.com/c/new" } : {};
    },
  });
  assertEquals(r.status, 200);
  assertEquals(r.calls.map((c) => `${c.method} ${c.path}`), ["POST checkout/sessions/cs_test_old/expire", "GET checkout/sessions/cs_test_old", "POST checkout/sessions"]);
});
