// A partner's Stripe account (MESITA-5722): off, nothing is read and no
// Stripe call is made; the first start makes one partners row and one
// transfers-only account, a later start (or two at once) links the same
// account; account.updated flips payouts_ready for a partner's account and
// touches no partner for a place's; a guest only ever reads their own row.
// The database and Stripe are fakes.

import { assert, assertEquals } from "jsr:@std/assert@1";
import type { AuthedUser } from "../core/auth.ts";
import { fakeAdmin, type FakeOp, type FakeResult } from "../testing/fake-admin.ts";
import type { StripeCall } from "../integrations/stripe/stripe.ts";
import { type ConnectEvent, handleConnectEvent } from "../wallet/connect-events.ts";
import {
  answerPartnerGet,
  PARTNER_CAPABILITIES,
  PARTNER_CONTROLLER,
  partnerAccountParams,
  type PartnerRow,
  payoutsReadyFrom,
  startPartnerOnboarding,
} from "./connect.ts";

const GUEST = "11111111-1111-4111-8111-111111111111";
const OTHER = "22222222-2222-4222-8222-222222222222";
const PLACE = "33333333-3333-4333-8333-333333333333";
const RETURN = "https://partners.mesita.ai/stripe";

const user = (id = GUEST) => ({ id, email: "ana@example.com", emailLower: "ana@example.com", phone: null, raw: {} }) as unknown as AuthedUser;

/** The partners table, the flag and (optionally) one place's account, as
 *  Postgres would answer them: consumer_id and stripe_account_id unique, an
 *  UPDATE applied only while its filters still hold. */
function store(opts: { flag: boolean; rows?: PartnerRow[]; placeAccount?: string }) {
  const rows: PartnerRow[] = opts.rows ?? [];
  let n = 0;
  const table = (op: FakeOp): FakeResult => {
    if (op.table === "app_config") return { data: { feature_flags: { genesis_partners: opts.flag } } };
    if (op.table === "place_payment_accounts" && op.kind === "select") {
      return { data: opts.placeAccount && op.filters.stripe_account_id === opts.placeAccount ? { place_id: PLACE, stripe_account_id: opts.placeAccount, livemode: false, last_event_created: null } : null };
    }
    if (op.table !== "partners") return { data: null };
    const match = (r: PartnerRow) =>
      (!("id" in op.filters) || r.id === op.filters.id) &&
      (!("consumer_id" in op.filters) || r.consumer_id === op.filters.consumer_id) &&
      (!("stripe_account_id" in op.filters) || r.stripe_account_id === op.filters.stripe_account_id) &&
      (!("stripe_account_id:is" in op.filters) || r.stripe_account_id === null);
    if (op.kind === "select") return { data: rows.find(match) ?? null };
    if (op.kind === "insert") {
      const p = op.payload as { consumer_id: string };
      if (!rows.some((r) => r.consumer_id === p.consumer_id)) {
        rows.push({ id: `00000000-0000-4000-8000-${String(++n).padStart(12, "0")}`, consumer_id: p.consumer_id, stripe_account_id: null, stripe_livemode: false, payouts_ready: false, deactivated_at: null });
      }
      return { data: null };
    }
    if (op.kind === "update") {
      const hit = rows.filter(match);
      for (const r of hit) Object.assign(r, op.payload);
      return { data: hit.map((r) => ({ id: r.id })) };
    }
    return { data: null };
  };
  return { rows, fake: fakeAdmin({ table }) };
}

/** Stripe as it behaves for these calls: one account per idempotency key,
 *  a link per ask, and each account's current state on a GET. */
function fakeStripe(state: Record<string, Record<string, unknown>> = {}) {
  const calls: Array<{ method: string; path: string; params?: Record<string, unknown>; key?: string }> = [];
  const byKey = new Map<string, string>();
  let n = 0;
  const call: StripeCall = async (method, path, params, opts) => {
    calls.push({ method, path, params, key: opts?.idempotencyKey });
    await Promise.resolve();
    if (method === "POST" && path === "accounts") {
      const key = opts?.idempotencyKey ?? `nokey${n}`;
      if (!byKey.has(key)) byKey.set(key, `acct_partner_${++n}`);
      return { id: byKey.get(key), capabilities: { transfers: "inactive" }, payouts_enabled: false };
    }
    if (method === "POST" && path === "account_links") return { url: `https://connect.stripe.com/setup/${String(params?.account)}` };
    if (method === "GET" && path.startsWith("accounts/")) return state[path.slice("accounts/".length)] ?? {};
    throw new Error(`unexpected ${method} ${path}`);
  };
  return { call, calls, accountsMade: () => byKey.size };
}

const partnerRow = (over: Partial<PartnerRow> = {}): PartnerRow => ({
  id: "00000000-0000-4000-8000-0000000a5722",
  consumer_id: GUEST,
  stripe_account_id: "acct_partner_x",
  stripe_livemode: false,
  payouts_ready: false,
  deactivated_at: null,
  ...over,
});

// ── The account Stripe is asked for ────────────────────────────────────────

Deno.test("the account: MX individual, transfers only, full agreement, Express with Mesita paying fees and losses", () => {
  assertEquals(PARTNER_CAPABILITIES, { transfers: { requested: true } });
  assertEquals(PARTNER_CONTROLLER, {
    stripe_dashboard: { type: "express" },
    fees: { payer: "application" },
    losses: { payments: "application" },
    requirement_collection: "stripe",
  });
  const p = partnerAccountParams({ partnerId: "p1", consumerId: GUEST, email: null });
  assertEquals(p.country, "MX");
  assertEquals(p.business_type, "individual");
  assertEquals(p.tos_acceptance, { service_agreement: "full" });
  assert(!("card_payments" in p.capabilities));
  assert(!("email" in p));
});

Deno.test("payouts are ready only when transfers is active and payouts are enabled", () => {
  assertEquals(payoutsReadyFrom({ capabilities: { transfers: "active" }, payouts_enabled: true }), true);
  assertEquals(payoutsReadyFrom({ capabilities: { transfers: "active" }, payouts_enabled: false }), false);
  assertEquals(payoutsReadyFrom({ capabilities: { transfers: "pending" }, payouts_enabled: true }), false);
  assertEquals(payoutsReadyFrom({}), false);
});

// ── Flag off ───────────────────────────────────────────────────────────────

Deno.test("flag off: both functions answer 404 not_available, read no partner and call no Stripe", async () => {
  const { fake } = store({ flag: false });
  const stripe = fakeStripe();
  const deps = { admin: fake.client, stripe: stripe.call, livemode: false };

  const start = await startPartnerOnboarding(deps, user(), { return_url: RETURN });
  assertEquals(start.status, 404);
  assertEquals((await start.json()).code, "not_available");
  const get = await answerPartnerGet(deps, user());
  assertEquals(get.status, 404);
  assertEquals((await get.json()).code, "not_available");

  assertEquals(stripe.calls, []);
  assertEquals(fake.ops.filter((o) => o.table !== "app_config"), []);
});

// ── Onboarding ─────────────────────────────────────────────────────────────

Deno.test("flag on: the first start makes one partners row and one account; a second start links the same account", async () => {
  const { rows, fake } = store({ flag: true });
  const stripe = fakeStripe();
  const deps = { admin: fake.client, stripe: stripe.call, livemode: false };

  const first = await startPartnerOnboarding(deps, user(), { return_url: RETURN });
  assertEquals(first.status, 200);
  const a = await first.json();
  assertEquals(a, { ok: true, url: "https://connect.stripe.com/setup/acct_partner_1", stripe_status: "onboarding" });
  assertEquals(rows.length, 1);
  assertEquals(rows[0].consumer_id, GUEST);
  assertEquals(rows[0].stripe_account_id, "acct_partner_1");

  const create = stripe.calls.find((c) => c.path === "accounts");
  assertEquals(create?.params?.capabilities, { transfers: { requested: true } });
  assertEquals(create?.params?.email, "ana@example.com");
  assertEquals(create?.key, `partner-connect:${rows[0].id}:test`);
  const link = stripe.calls.find((c) => c.path === "account_links");
  assertEquals(link?.params?.return_url, `${RETURN}?stripe=return`);
  assertEquals(link?.params?.refresh_url, `${RETURN}?stripe=refresh`);

  const second = await startPartnerOnboarding(deps, user(), { return_url: RETURN });
  assertEquals((await second.json()).url, "https://connect.stripe.com/setup/acct_partner_1");
  assertEquals(rows.length, 1);
  assertEquals(stripe.calls.filter((c) => c.path === "accounts").length, 1, "no second account create");
});

Deno.test("two first starts at once: one partners row, one account, both links for it", async () => {
  const { rows, fake } = store({ flag: true });
  const stripe = fakeStripe();
  const deps = { admin: fake.client, stripe: stripe.call, livemode: false };

  const [r1, r2] = await Promise.all([
    startPartnerOnboarding(deps, user(), { return_url: RETURN }),
    startPartnerOnboarding(deps, user(), { return_url: RETURN }),
  ]);
  const [b1, b2] = [await r1.json(), await r2.json()];
  assertEquals(rows.length, 1);
  assertEquals(stripe.accountsMade(), 1);
  assertEquals(rows[0].stripe_account_id, "acct_partner_1");
  assertEquals(b1.url, "https://connect.stripe.com/setup/acct_partner_1");
  assertEquals(b2.url, "https://connect.stripe.com/setup/acct_partner_1");
});

Deno.test("an account from the other Stripe mode is replaced; a deactivated partner is refused; a foreign return_url is invalid", async () => {
  const other = store({ flag: true, rows: [partnerRow({ stripe_account_id: "acct_live_old", stripe_livemode: true })] });
  const stripe = fakeStripe();
  const res = await startPartnerOnboarding({ admin: other.fake.client, stripe: stripe.call, livemode: false }, user(), { return_url: RETURN });
  assertEquals((await res.json()).url, "https://connect.stripe.com/setup/acct_partner_1");
  assertEquals(other.rows[0].stripe_account_id, "acct_partner_1");
  assertEquals(other.rows[0].stripe_livemode, false);

  const gone = store({ flag: true, rows: [partnerRow({ deactivated_at: "2026-12-01T00:00:00Z" })] });
  const s2 = fakeStripe();
  const refused = await startPartnerOnboarding({ admin: gone.fake.client, stripe: s2.call, livemode: false }, user(), { return_url: RETURN });
  assertEquals(refused.status, 409);
  assertEquals(s2.calls, []);

  const bad = await startPartnerOnboarding({ admin: gone.fake.client, stripe: s2.call, livemode: false }, user(), { return_url: "https://evil.example/x" });
  assertEquals(bad.status, 400);
});

// ── Reading ────────────────────────────────────────────────────────────────

Deno.test("get: a guest reads only their own row; another guest reads not a partner, none", async () => {
  const { fake } = store({ flag: true, rows: [partnerRow({ payouts_ready: true })] });
  const stripe = fakeStripe();
  const deps = { admin: fake.client, stripe: stripe.call, livemode: false };

  const mine = await answerPartnerGet(deps, user(GUEST));
  assertEquals(await mine.json(), { ok: true, partner: true, stripe_status: "ready", partner_code: null });

  const theirs = await answerPartnerGet(deps, user(OTHER));
  assertEquals(await theirs.json(), { ok: true, partner: false, stripe_status: "none", partner_code: null });
  const reads = fake.ops.filter((o) => o.table === "partners");
  assert(reads.every((o) => o.filters.consumer_id === GUEST || o.filters.consumer_id === OTHER));
  assertEquals(reads.filter((o) => o.filters.consumer_id === OTHER).length, 1);
  assertEquals(stripe.calls, [], "a ready account is not re-read");
});

Deno.test("get: an account still onboarding is re-read from Stripe; a failed read answers the stored state", async () => {
  const { rows, fake } = store({ flag: true, rows: [partnerRow()] });
  const stripe = fakeStripe({ acct_partner_x: { capabilities: { transfers: "active" }, payouts_enabled: true } });
  const res = await answerPartnerGet({ admin: fake.client, stripe: stripe.call, livemode: false }, user());
  assertEquals(await res.json(), { ok: true, partner: true, stripe_status: "ready", partner_code: null });
  assertEquals(rows[0].payouts_ready, true);

  const again = store({ flag: true, rows: [partnerRow()] });
  const broken: StripeCall = () => Promise.reject(new Error("stripe down"));
  const res2 = await answerPartnerGet({ admin: again.fake.client, stripe: broken, livemode: false }, user());
  assertEquals(await res2.json(), { ok: true, partner: true, stripe_status: "onboarding", partner_code: null });
});

// ── The Connect webhook ────────────────────────────────────────────────────

function accountUpdated(account: string): ConnectEvent {
  return { id: `evt_5722_${Math.random().toString(36).slice(2, 8)}`, type: "account.updated", account, livemode: false, created: 1_800_000_000, data: { object: { id: account } } };
}

Deno.test("account.updated for a partner's account that reports transfers active flips payouts_ready", async () => {
  const { rows, fake } = store({ flag: true, rows: [partnerRow()] });
  const stripe = fakeStripe({ acct_partner_x: { id: "acct_partner_x", capabilities: { transfers: "active" }, payouts_enabled: true } });
  const r = await handleConnectEvent({ admin: fake.client, stripe: stripe.call, livemode: false }, accountUpdated("acct_partner_x"));
  assertEquals(r.status, 200);
  assertEquals(r.body.outcome, "partner_account_updated");
  assertEquals(rows[0].payouts_ready, true);

  // A later event saying transfers went inactive turns it off again.
  stripe.calls.length = 0;
  const s2 = fakeStripe({ acct_partner_x: { capabilities: { transfers: "inactive" }, payouts_enabled: true } });
  await handleConnectEvent({ admin: fake.client, stripe: s2.call, livemode: false }, accountUpdated("acct_partner_x"));
  assertEquals(rows[0].payouts_ready, false);
});

Deno.test("account.updated for a place's account changes no partner row; another type for a partner's account is ignored", async () => {
  const { rows, fake } = store({ flag: true, rows: [partnerRow()], placeAccount: "acct_place_5722" });
  const stripe = fakeStripe();
  const r = await handleConnectEvent({ admin: fake.client, stripe: stripe.call, livemode: false }, accountUpdated("acct_place_5722"));
  assertEquals(r.body.outcome, "account_updated");
  assertEquals(r.body.place_id, PLACE);
  assertEquals(fake.ops.filter((o) => o.table === "partners"), []);
  assertEquals(rows[0].payouts_ready, false);

  const other = await handleConnectEvent({ admin: fake.client, stripe: stripe.call, livemode: false }, { ...accountUpdated("acct_partner_x"), type: "checkout.session.completed" });
  assertEquals(other.body.ignored, "partner_account");
});

Deno.test("account.updated for a partner whose Stripe read fails answers 500, so Stripe retries", async () => {
  const { rows, fake } = store({ flag: true, rows: [partnerRow()] });
  const broken: StripeCall = () => Promise.reject(new Error("stripe down"));
  const r = await handleConnectEvent({ admin: fake.client, stripe: broken, livemode: false }, accountUpdated("acct_partner_x"));
  assertEquals(r.status, 500);
  assertEquals(rows[0].payouts_ready, false);
});
