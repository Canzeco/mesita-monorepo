// MESITA-8110 (auth and money): who may see a voucher's key, who may take the
// credit, and that a refund found at Stripe comes before the claim.

import { assert, assertEquals } from "jsr:@std/assert@1";
import { type StripeCall, StripeError } from "../integrations/stripe/stripe.ts";
import { fakeAdmin, type FakeOp, type FakeResult } from "../testing/fake-admin.ts";
import { claimLink, readLink, readQuick, setQuickEmail } from "./quick-link.ts";
import { hashBrowserKey, hashVoucherKey, newVoucherKey } from "./voucher-link.ts";

const ID = "00000000-0000-4000-8000-000000008110";
const PLACE = "00000000-0000-4000-8000-0000000a8110";
const GUEST = "00000000-0000-4000-8000-0000000c8110";
const SECRET = "service-key-for-tests";
const BROWSER = "b".repeat(43);
const NOW = Date.parse("2026-12-28T18:00:00Z");
const link = await newVoucherKey(SECRET);
const browserHash = await hashBrowserKey(BROWSER);

const STATE = {
  purchase_id: ID, place_id: PLACE, voucher: "voucher_200", currency: "mxn", livemode: false, state: "ready", kind: "credit",
  price_left_cents: 20000, bonus_left_cents: 1000, bonus_at: "2026-12-28T20:00:00Z", claimed: false, consumer_id: null, email_status: "sent", email_version: 2,
};
const CLAIMED = { ok: true, outcome: "claimed", kind: "credit", purchase_id: ID, place_id: PLACE, voucher: "voucher_200", currency: "mxn", price_left_cents: 20000, bonus_left_cents: 1000, bonus_at: "2026-12-28T20:00:00Z" };

type Opts = {
  state?: Record<string, unknown> | null;
  paidAt?: string | null;
  settle?: FakeResult;
  claim?: Record<string, unknown>;
  replace?: Record<string, unknown>;
  limit?: Record<string, unknown>;
  stripe?: StripeCall | null;
  sealed?: string;
  mailReady?: boolean;
  livemode?: boolean;
};

const paidSession: StripeCall = (_m, path) =>
  Promise.resolve(
    path.startsWith("checkout/sessions/")
      ? {
        id: "cs_test_1", metadata: { purchase_id: ID }, amount_total: 20000, currency: "mxn", livemode: false, status: "complete", payment_status: "paid",
        payment_intent: { id: "pi_1", latest_charge: { id: "ch_1", created: NOW / 1000 - 60, amount: 20000, currency: "mxn", amount_refunded: 0, disputed: false } },
      }
      : {},
  );

function door(o: Opts = {}) {
  const db = fakeAdmin({
    table: (op: FakeOp): FakeResult => {
      if (op.table === "wallet_purchases") {
        if (op.kind !== "select" || !op.single) return { data: [] };
        const known = op.filters.id === ID || op.filters.stripe_checkout_session_id === "cs_test_1";
        return {
          data: known
            ? { id: ID, place_id: PLACE, paid_by: "quick_checkout", status: "credited", voucher: "voucher_200", amount_cents: 20000, currency: "mxn", livemode: false, stripe_account_id: "acct_1", stripe_checkout_session_id: "cs_test_1", paid_at: o.paidAt === undefined ? "2026-12-28T17:00:00Z" : o.paidAt }
            : null,
        };
      }
      if (op.table === "voucher_links") {
        const known = op.filters.purchase_id === ID || op.filters.key_hash === link.hash;
        return { data: known ? { purchase_id: ID, browser_hash: browserHash, key_sealed: o.sealed ?? link.sealed, payer_email: "ana@gmail.com" } : null };
      }
      return { data: op.single ? null : [] };
    },
    rpc: (name) => {
      switch (name) {
        case "voucher_link_state":
          return { data: o.state === null ? null : { ...STATE, ...o.state } };
        case "wallet_quick_settle":
          return o.settle ?? { data: { ok: true, outcome: "already_paid", state: "ready" } };
        case "wallet_voucher_claim":
          return { data: o.claim ?? CLAIMED };
        case "voucher_link_email_replace":
          return { data: o.replace ?? { ok: true, email_version: 2 } };
        case "limit_take":
          return { data: o.limit ?? { ok: true, code: "ok", used: 1, max: 10 } };
        default:
          return { data: null };
      }
    },
  });
  const deps = { admin: db.client, secret: SECRET, stripe: o.stripe === undefined ? paidSession : o.stripe, livemode: o.livemode ?? false, mailReady: o.mailReady ?? true, now: () => NOW };
  const names = () => db.rpcs.map((c) => c.name);
  const givenBack = () => db.ops.some((x) => x.table === "app_limit_takes" && x.kind === "delete");
  return { db, deps, names, givenBack };
}
const read = async (r: Promise<Response>) => {
  const res = await r;
  return { status: res.status, body: await res.json() };
};
const both = { session_id: "cs_test_1", browser_key: BROWSER };

Deno.test("the return page needs both secrets; either one wrong is the same answer", async () => {
  const ok = await read(readQuick(door().deps, both));
  assertEquals([ok.status, ok.body.state, ok.body.key, ok.body.link], [200, "ready", link.key, `https://mesita.ai/v/${link.key}`]);
  assertEquals([ok.body.email, ok.body.email_changes_left], ["a***@g***.com", 2]);
  const answers = [];
  for (const body of [{ ...both, browser_key: "c".repeat(43) }, { ...both, session_id: "cs_test_2" }, { session_id: "cs_test_2", browser_key: "c".repeat(43) }]) {
    answers.push(await read(readQuick(door().deps, body)));
    answers.push(await read(setQuickEmail(door().deps, { ...body, email: "x@y.com" })));
  }
  for (const a of answers) assertEquals(a, { status: 404, body: { ok: false, code: "gone", error: "That link isn't here." } });
  assertEquals((await read(readQuick(door().deps, { session_id: "cs_test_1" }))).body.field, "browser_key");
});

Deno.test("the key and the address come only with ready", async () => {
  for (const state of ["waiting", "expired", "refunded", "checking", "disputed", "taken"]) {
    const r = await read(readQuick(door({ state: { state } }).deps, both));
    assertEquals([r.body.state, "key" in r.body, "link" in r.body, "email" in r.body], [state, false, false, false]);
    assert(!JSON.stringify(r.body).includes(link.key));
  }
  // A seal that does not open: ready, with no key to show.
  const r = await read(readQuick(door({ sealed: "broken" }).deps, both));
  assertEquals([r.status, r.body.state, r.body.key, r.body.link], [200, "ready", null, null]);
});

Deno.test("unpaid is settled live; with Stripe down the stored state answers", async () => {
  const live = door({ paidAt: null });
  assertEquals((await read(readQuick(live.deps, both))).status, 200);
  assert(live.names().includes("wallet_quick_settle"));
  const down = await read(readQuick(door({ paidAt: null, state: { state: "waiting" }, stripe: () => Promise.reject(new Error("down")) }).deps, both));
  assertEquals([down.status, down.body.state], [200, "waiting"]);
});

Deno.test("another address: a new key is stored, and every refusal has its code", async () => {
  const t = door();
  const r = await read(setQuickEmail(t.deps, { ...both, email: " Luis@Example.com " }));
  assertEquals([r.status, r.body.email_status, r.body.email_changes_left], [200, "pending", 2]);
  const args = t.db.rpcs.find((c) => c.name === "voucher_link_email_replace")?.args;
  assertEquals(args?.p_key_hash, await hashVoucherKey(r.body.key));
  assert(r.body.key !== link.key && !JSON.stringify(args).includes(r.body.key));
  for (const [code, status] of [["claimed", 409], ["refunded", 409], ["disputed", 409], ["not_ready", 409], ["too_many_changes", 429], ["gone", 404]] as const) {
    const no = await read(setQuickEmail(door({ replace: { ok: false, code } }).deps, { ...both, email: "x@y.com" }));
    assertEquals([no.status, no.body.code], [status, code]);
  }
  const bad = door();
  assertEquals((await read(setQuickEmail(bad.deps, { ...both, email: "nope" }))).body.code, "email");
  const mute = door({ mailReady: false });
  assertEquals((await read(setQuickEmail(mute.deps, { ...both, email: "x@y.com" }))).body.code, "email_not_ready");
  assertEquals([bad.names(), mute.names()], [[], []]);
});

Deno.test("looking at a link takes nothing and says nothing of who paid", async () => {
  const t = door();
  const r = await read(readLink(t.deps, { key: link.key }));
  assertEquals([r.status, r.body.state, r.body.price_cents, r.body.bonus_cents], [200, "ready", 20000, 1000]);
  assertEquals(t.names(), ["voucher_link_state"]);
  const said = JSON.stringify(r.body);
  for (const secret of ["ana", "gmail", "cs_test_1", ID, "email", "claimed", "consumer"]) assert(!said.includes(secret), secret);
  for (const o of [{ state: { state: "waiting" } }, { state: { state: "expired" } }, { livemode: true }]) {
    assertEquals((await read(readLink(door(o).deps, { key: link.key }))).body.code, "gone");
  }
  assertEquals((await read(readLink(door().deps, { key: "z".repeat(43) }))).body.code, "gone");
});

Deno.test("a claim asks Stripe first, then gives the credit to the signed-in person, once", async () => {
  const t = door();
  const r = await read(claimLink(t.deps, GUEST, { key: link.key }));
  assertEquals([r.status, r.body.outcome, r.body.price_cents, r.body.bonus_landed], [200, "claimed", 20000, false]);
  const order = t.names();
  assert(order.indexOf("wallet_quick_settle") > order.indexOf("limit_take") && order.indexOf("wallet_voucher_claim") > order.indexOf("wallet_quick_settle"), order.join());
  assertEquals(t.db.rpcs.find((c) => c.name === "wallet_voucher_claim")?.args, { p_key_hash: link.hash, p_consumer_id: GUEST, p_livemode: false });
  assertEquals(t.givenBack(), false);

  // Taken already: the database answers, with no slot and no Stripe.
  const again = door({ state: { claimed: true, state: "taken" }, claim: { ok: false, code: "claimed" }, stripe: () => Promise.reject(new Error("not asked")) });
  assertEquals((await read(claimLink(again.deps, GUEST, { key: link.key }))).body.code, "claimed");
  assertEquals(again.names().includes("limit_take"), false);
});

Deno.test("nothing is taken when Stripe is silent, the payment is gone, or the day's limit is reached; the slot goes back", async () => {
  const down = door({ stripe: () => Promise.reject(new Error("timeout")) });
  assertEquals((await read(claimLink(down.deps, GUEST, { key: link.key }))).body.code, "stripe_unavailable");
  assertEquals([down.names().includes("wallet_voucher_claim"), down.givenBack()], [false, true]);

  const refunded = door({ claim: { ok: false, code: "refunded" } });
  const r = await read(claimLink(refunded.deps, GUEST, { key: link.key }));
  assertEquals([r.status, r.body.code, refunded.givenBack()], [409, "refunded", true]);

  const slow = door({ limit: { ok: false, code: "limit", max: 10, retry_at: "2026-12-29T18:00:00Z" } });
  const no = await read(claimLink(slow.deps, GUEST, { key: link.key }));
  assertEquals([no.status, no.body.code, no.body.retry_at, slow.names().includes("wallet_voucher_claim")], [429, "daily_limit", "2026-12-29T18:00:00Z", false]);
});

Deno.test("a paid voucher is still owed when the place cut Stripe off: taken from the stored state, and staff are told", async () => {
  const cut: StripeCall = (_m, path) => Promise.reject(new StripeError(path, "invalid_request_error", "account_invalid", 403, "no access"));
  const t = door({ stripe: cut });
  assertEquals((await read(claimLink(t.deps, GUEST, { key: link.key }))).body.outcome, "claimed");
  assertEquals(t.db.rpcs.find((c) => c.name === "wallet_note_finding")?.args.p_check, "voucher_taken_unchecked");
  // Never for one that was not seen as paid.
  const unpaid = door({ stripe: cut, state: { state: "waiting" } });
  assertEquals((await read(claimLink(unpaid.deps, GUEST, { key: link.key }))).body.code, "stripe_unavailable");
  assertEquals(unpaid.names().includes("wallet_voucher_claim"), false);
});

Deno.test("a changed service key loses the shown link and nothing else: the browser gets a new one, and the old one still gives the credit", async () => {
  const after = (o: Opts = {}) => ({ ...door(o).deps, secret: "another-service-key" });
  const page = await read(readQuick(after(), both));
  assertEquals([page.status, page.body.state, page.body.key], [200, "ready", null]);
  assertEquals((await read(setQuickEmail(after(), { ...both, email: "x@y.com" }))).status, 200);
  assertEquals((await read(claimLink(after(), GUEST, { key: link.key }))).body.outcome, "claimed");
});
