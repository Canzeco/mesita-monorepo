// MESITA-3305 — the Connect receiver's rules: the signature gate, the
// replay guard, and one fixture per event and per failure class. The
// database and Stripe are fakes; the RPCs' own arithmetic is pgTAP's
// (wallet_card.test.sql).

import { assert, assertEquals } from "jsr:@std/assert@1";
import { handleConnectEvent } from "./connect-events.ts";
import { CONNECT_EVENT_TYPES, type ConnectEvent } from "./connect-event-shape.ts";
import { parseSignatureHeader, signPayload, verifyStripeSignature } from "./connect-event-signature.ts";
import { type FakeOp, fakeAdmin, type FakeResult } from "../testing/fake-admin.ts";
import { type StripeCall } from "../integrations/stripe/stripe.ts";
import { FEE_AT_CHARGE } from "./fee.ts";

const SECRET = "whsec_test_3305";
const ACCT = "acct_place_3305";
const PLACE = "00000000-0000-4000-8000-0000000a3305";
const PAYMENT = "00000000-0000-4000-8000-0000000b3305";
const PURCHASE = "00000000-0000-4000-8000-0000000c3305";

const noStripe: StripeCall = () => Promise.reject(new Error("no stripe call expected"));

function event(type: string, object: Record<string, unknown>, extra: Partial<ConnectEvent> = {}): ConnectEvent {
  return { id: `evt_${type}_${Math.random().toString(36).slice(2, 8)}`, type, account: ACCT, livemode: false, created: 1_800_000_000, data: { object }, ...extra };
}

// ── The signature ──────────────────────────────────────────────────────────

Deno.test("signature: Stripe's own scheme verifies, a wrong secret or a mangled header does not", async () => {
  const raw = JSON.stringify({ id: "evt_1", type: "account.updated" });
  const header = await signPayload(SECRET, raw, 1_000);
  assertEquals(parseSignatureHeader(header)?.t, 1_000);
  assertEquals(await verifyStripeSignature(raw, header, SECRET, 1_100), { ok: true });
  assertEquals(await verifyStripeSignature(raw, header, "whsec_other", 1_100), { ok: false, code: "bad_signature" });
  assertEquals(await verifyStripeSignature(raw + " ", header, SECRET, 1_100), { ok: false, code: "bad_signature" });
  assertEquals(await verifyStripeSignature(raw, null, SECRET, 1_100), { ok: false, code: "bad_signature" });
  assertEquals(await verifyStripeSignature(raw, "t=abc,v1=zz", SECRET, 1_100), { ok: false, code: "bad_signature" });
});

Deno.test("signature: a good signature older than 300 s is stale_event, within it is fine either way", async () => {
  const raw = "{}";
  const header = await signPayload(SECRET, raw, 10_000);
  assertEquals(await verifyStripeSignature(raw, header, SECRET, 10_301), { ok: false, code: "stale_event" });
  assertEquals(await verifyStripeSignature(raw, header, SECRET, 10_300), { ok: true });
  assertEquals(await verifyStripeSignature(raw, header, SECRET, 9_700), { ok: true });
});

/** The event rows a fake database keeps, as Postgres runs them: the insert's
 *  unique key; each UPDATE applied only while its filters (processed_at is
 *  null, received_at before the cutoff) still hold, one at a time. */
type EventRow = { processed_at: string | null; received_at: string };
function eventRows(rest: (op: FakeOp) => FakeResult) {
  const rows = new Map<string, EventRow>();
  const table = (op: FakeOp): FakeResult => {
    if (op.table !== "stripe_connect_events") return rest(op);
    if (op.kind === "insert") {
      const id = (op.payload as { id: string }).id;
      if (rows.has(id)) return { error: { code: "23505", message: "duplicate key" } };
      rows.set(id, { processed_at: null, received_at: new Date().toISOString() });
      return { data: null };
    }
    const id = op.filters.id as string;
    const row = rows.get(id);
    if (op.kind === "select") return { data: row ? { ...row } : null };
    if (op.kind === "delete") rows.delete(id);
    if (op.kind === "update") {
      if (!row) return { data: [] };
      if ("processed_at:is" in op.filters && row.processed_at !== null) return { data: [] };
      const cutoff = op.filters["received_at:lt"];
      if (typeof cutoff === "string" && !(Date.parse(row.received_at) < Date.parse(cutoff))) return { data: [] };
      Object.assign(row, op.payload);
      return { data: [{ id }] };
    }
    return { data: null };
  };
  return { rows, table };
}

/** A row a delivery left unprocessed: one that died (older than the window)
 *  or one working now (fresh). */
const dead = (): EventRow => ({ processed_at: null, received_at: new Date(Date.now() - 11 * 60_000).toISOString() });
const fresh = (): EventRow => ({ processed_at: null, received_at: new Date(Date.now() - 60_000).toISOString() });

// ── The guards before any work ─────────────────────────────────────────────

function accountTable(known: boolean, lastEvent: number | null = null) {
  return (op: FakeOp): FakeResult => {
    if (op.table === "place_payment_accounts" && op.kind === "select") {
      return { data: known ? { place_id: PLACE, stripe_account_id: ACCT, livemode: false, last_event_created: lastEvent } : null };
    }
    return { data: null };
  };
}

Deno.test("an event from the other Stripe universe is acknowledged and ignored before any read", async () => {
  const fake = fakeAdmin({ table: accountTable(true) });
  const r = await handleConnectEvent({ admin: fake.client, stripe: noStripe, livemode: false }, event("checkout.session.completed", {}, { livemode: true }));
  assertEquals(r, { status: 200, body: { ok: true, ignored: "livemode" } });
  assertEquals(fake.ops.length, 0);
});

Deno.test("an unknown account is acknowledged and ignored; nothing is inserted", async () => {
  const fake = fakeAdmin({ table: accountTable(false) });
  const r = await handleConnectEvent({ admin: fake.client, stripe: noStripe, livemode: false }, event("checkout.session.completed", { id: "cs_1" }));
  assertEquals(r.body.ignored, "unknown_account");
  assertEquals(fake.ops.filter((o) => o.table === "stripe_connect_events").length, 0);
});

Deno.test("a replayed event id whose work finished is a duplicate insert: 200 ignored replay, no RPC", async () => {
  const store = eventRows(accountTable(true));
  const fake = fakeAdmin({ table: store.table });
  const e = event("checkout.session.completed", { id: "cs_1", metadata: { payment_id: PAYMENT }, payment_status: "paid" });
  store.rows.set(e.id, { processed_at: "2026-11-09T00:00:00Z", received_at: "2026-11-09T00:00:00Z" });
  const r = await handleConnectEvent({ admin: fake.client, stripe: noStripe, livemode: false }, e);
  assertEquals(r, { status: 200, body: { ok: true, ignored: "replay" } });
  assertEquals(fake.rpcs, []);
});

Deno.test("every handled type: a duplicate whose delivery died is run again (it takes the row); one still being worked on answers 409 and runs nothing (MESITA-5874)", async () => {
  for (const type of CONNECT_EVENT_TYPES) {
    const store = eventRows(accountTable(true));
    const fake = fakeAdmin({ table: store.table });
    const e = event(type, { id: "obj_5874", metadata: {} });

    store.rows.set(e.id, fresh());
    const busy = await handleConnectEvent({ admin: fake.client, stripe: noStripe, livemode: false }, e);
    assertEquals(busy, { status: 409, body: { ok: false, code: "replay_in_progress", event_id: e.id } }, type);
    assertEquals(fake.rpcs, [], type);
    assertEquals(fake.ops.filter((o) => o.table !== "place_payment_accounts" && o.table !== "stripe_connect_events"), [], type);

    store.rows.set(e.id, dead());
    const retry = await handleConnectEvent({ admin: fake.client, stripe: noStripe, livemode: false }, e);
    assert(retry.status !== 409 && retry.body.ignored !== "replay", `${type}: the dead delivery's retry runs the work`);
    const took = fake.ops.find((o) => o.table === "stripe_connect_events" && o.kind === "update" && "received_at:lt" in o.filters);
    assertEquals(took?.filters["processed_at:is"], null, type);
  }
});

Deno.test("two retries at once of a dead event: one takes the row and settles, the other answers 409; the RPC runs once", async () => {
  const store = eventRows(accountTable(true));
  const fake = fakeAdmin({ table: store.table, rpc: () => ({ data: { ok: true, outcome: "paid" } }) });
  const e = event("checkout.session.completed", { id: "cs_5874", metadata: { payment_id: PAYMENT }, payment_status: "paid", payment_intent: "pi_5874" });
  store.rows.set(e.id, dead());
  const answers = await Promise.all([
    handleConnectEvent({ admin: fake.client, stripe: noStripe, livemode: false }, e),
    handleConnectEvent({ admin: fake.client, stripe: noStripe, livemode: false }, e),
  ]);
  assertEquals(answers.map((a) => a.status).sort(), [200, 409]);
  assertEquals(fake.rpcs.filter((r) => r.name === "wallet_settle_payment").length, 1);
  assertEquals(typeof store.rows.get(e.id)?.processed_at, "string");
});

// ── checkout.session.completed ─────────────────────────────────────────────

Deno.test("completed: metadata names the payment → wallet_settle_payment once, the event row is marked processed", async () => {
  const fake = fakeAdmin({
    table: accountTable(true),
    rpc: (name) => ({ data: name === "wallet_settle_payment" ? { ok: true, outcome: "paid" } : { ok: true } }),
  });
  const e = event("checkout.session.completed", { id: "cs_1", metadata: { payment_id: PAYMENT }, payment_status: "paid", payment_intent: "pi_1" });
  const r = await handleConnectEvent({ admin: fake.client, stripe: noStripe, livemode: false }, e);
  assertEquals(r, { status: 200, body: { ok: true, payment_id: PAYMENT, outcome: "paid" } });
  assertEquals(fake.rpcs, [{ name: "wallet_settle_payment", args: { p_payment_id: PAYMENT, p_payment_intent: "pi_1" } }]);
  const done = fake.ops.find((o) => o.table === "stripe_connect_events" && o.kind === "update");
  assertEquals(typeof (done?.payload as { processed_at?: unknown })?.processed_at, "string");
  assertEquals(done?.filters, { id: e.id });
});

Deno.test("completed: a voucher purchase is credited from the event's time: what was paid at once, the bonus 3 hours later (MESITA-5145)", async () => {
  const fake = fakeAdmin({
    table: accountTable(true),
    rpc: () => ({ data: { ok: true, outcome: "credited" } }),
  });
  const r = await handleConnectEvent(
    { admin: fake.client, stripe: noStripe, livemode: false },
    event("checkout.session.completed", { id: "cs_2", metadata: { purchase_id: PURCHASE, voucher: "voucher_200" }, payment_status: "paid", payment_intent: "pi_2" }),
  );
  assertEquals(r.body, { ok: true, purchase_id: PURCHASE, outcome: "credited" });
  assertEquals(fake.rpcs[0].name, "wallet_credit_purchase");
  assertEquals(fake.rpcs[0].args.p_available_at, new Date(1_800_000_000 * 1000).toISOString());
  assertEquals(fake.rpcs[0].args.p_bonus_available_at, new Date((1_800_000_000 + 10800) * 1000).toISOString());
});

Deno.test("completed before the session id is stored: metadata is missing, the session id finds the row", async () => {
  const fake = fakeAdmin({
    table: (op) => {
      if (op.table === "wallet_payments" && op.kind === "select" && op.filters.stripe_checkout_session_id === "cs_3") return { data: { id: PAYMENT } };
      if (op.table === "wallet_purchases" && op.kind === "select") return { data: null };
      return accountTable(true)(op);
    },
    rpc: () => ({ data: { ok: true, outcome: "paid" } }),
  });
  const r = await handleConnectEvent({ admin: fake.client, stripe: noStripe, livemode: false }, event("checkout.session.completed", { id: "cs_3", payment_status: "paid" }));
  assertEquals(r.body, { ok: true, payment_id: PAYMENT, outcome: "paid" });
});

Deno.test("completed on a known account with a session no row names answers 5xx and forgets the event, so Stripe retries", async () => {
  const fake = fakeAdmin({
    table: (op) => (op.table === "wallet_payments" || op.table === "wallet_purchases") ? { data: null } : accountTable(true)(op),
  });
  const e = event("checkout.session.completed", { id: "cs_none", payment_status: "paid" });
  const r = await handleConnectEvent({ admin: fake.client, stripe: noStripe, livemode: false }, e);
  assertEquals(r.status, 500);
  assertEquals(r.body.code, "settle_failed");
  assertEquals(r.body.event_id, e.id);
  assertEquals(r.body.account, ACCT);
  const forgot = fake.ops.find((o) => o.table === "stripe_connect_events" && o.kind === "delete");
  assertEquals(forgot?.filters, { id: e.id });
});

Deno.test("an RPC that throws answers 500 and forgets the event; the same event again runs the work once", async () => {
  let fail = true;
  const fake = fakeAdmin({
    table: accountTable(true),
    rpc: () => fail ? { error: { message: "deadlock detected" } } : { data: { ok: true, outcome: "paid" } },
  });
  const e = event("checkout.session.completed", { id: "cs_4", metadata: { payment_id: PAYMENT }, payment_status: "paid" });
  const first = await handleConnectEvent({ admin: fake.client, stripe: noStripe, livemode: false }, e);
  assertEquals(first.status, 500);
  assertEquals(fake.ops.filter((o) => o.table === "stripe_connect_events" && o.kind === "delete").length, 1);
  fail = false;
  const second = await handleConnectEvent({ admin: fake.client, stripe: noStripe, livemode: false }, e);
  assertEquals(second.status, 200);
  assertEquals(fake.rpcs.filter((r) => r.name === "wallet_settle_payment").length, 2);
});

Deno.test("completed but unpaid credits nothing", async () => {
  const fake = fakeAdmin({ table: accountTable(true) });
  const r = await handleConnectEvent({ admin: fake.client, stripe: noStripe, livemode: false }, event("checkout.session.completed", { id: "cs_5", metadata: { payment_id: PAYMENT }, payment_status: "unpaid" }));
  assertEquals(r.body.ignored, "unpaid");
  assertEquals(fake.rpcs, []);
});

// ── checkout.session.expired ───────────────────────────────────────────────

Deno.test("expired: a payment's hold is released through wallet_release_payment; a purchase is closed", async () => {
  const fake = fakeAdmin({ table: accountTable(true), rpc: () => ({ data: { ok: true } }) });
  const r = await handleConnectEvent({ admin: fake.client, stripe: noStripe, livemode: false }, event("checkout.session.expired", { id: "cs_6", metadata: { payment_id: PAYMENT } }));
  assertEquals(r.body, { ok: true, payment_id: PAYMENT, outcome: "expired" });
  assertEquals(fake.rpcs, [{ name: "wallet_release_payment", args: { p_payment_id: PAYMENT, p_status: "expired", p_error: null } }]);

  const fake2 = fakeAdmin({ table: accountTable(true) });
  await handleConnectEvent({ admin: fake2.client, stripe: noStripe, livemode: false }, event("checkout.session.expired", { id: "cs_7", metadata: { purchase_id: PURCHASE } }));
  const upd = fake2.ops.find((o) => o.table === "wallet_purchases" && o.kind === "update");
  assertEquals((upd?.payload as { status: string }).status, "expired");
  assertEquals(upd?.filters["status:in"], ["opening", "open"]);
});

// ── charge.refunded ────────────────────────────────────────────────────────

Deno.test("refunded: two partial refunds in reverse order each hand Stripe's cumulative amount to the RPC; no application fee is read (MESITA-3461)", async () => {
  const feeReads: string[] = [];
  const stripe: StripeCall = (_m, path) => {
    feeReads.push(path);
    return Promise.resolve({});
  };
  const fake = fakeAdmin({
    table: (op) => {
      if (op.table === "wallet_payments" && op.kind === "select" && op.filters.stripe_payment_intent_id === "pi_9") return { data: { id: PAYMENT } };
      if (op.table === "wallet_purchases" && op.kind === "select") return { data: null };
      return accountTable(true)(op);
    },
    rpc: (name) => ({ data: name === "wallet_refund_payment" ? { ok: true, outcome: "applied", status: "partly_refunded" } : { ok: true } }),
  });
  const deps = { admin: fake.client, stripe, livemode: false };
  // The later refund (cumulative 300) arrives first, then the earlier one (cumulative 100).
  await handleConnectEvent(deps, event("charge.refunded", { id: "ch_1", payment_intent: "pi_9", amount_refunded: 300, application_fee: "fee_1" }));
  await handleConnectEvent(deps, event("charge.refunded", { id: "ch_1", payment_intent: "pi_9", amount_refunded: 100, application_fee: "fee_1" }));
  const refunds = fake.rpcs.filter((r) => r.name === "wallet_refund_payment").map((r) => r.args.p_amount_refunded);
  assertEquals(refunds, [300, 100]);
  assertEquals(fake.rpcs.some((r) => r.name === "wallet_note_fee_refund"), false);
  assertEquals(feeReads, []);
});

Deno.test("refunded: a charge no row names is acknowledged and ignored", async () => {
  const fake = fakeAdmin({ table: (op) => (op.table === "wallet_payments" || op.table === "wallet_purchases") ? { data: null } : accountTable(true)(op) });
  const r = await handleConnectEvent({ admin: fake.client, stripe: noStripe, livemode: false }, event("charge.refunded", { id: "ch_2", payment_intent: "pi_x", amount_refunded: 5 }));
  assertEquals(r.body.ignored, "unknown_charge");
});

// ── MESITA-5609 (money): on a voucher charge that carried Mesita's fee, the
//    fee the ledger records as returned is the fee Stripe returned. The
//    refund RPC no longer works out a share for such a row (pgTAP:
//    wallet_fee_returned.test.sql); the receiver reads the charge's
//    ApplicationFee and writes Stripe's own number. ─────────────────────────

/** pi_f pays one voucher purchase whose charge carried a MX$10 fee. */
function feeChargeTable(op: FakeOp): FakeResult {
  if (op.table === "wallet_purchases" && op.kind === "select" && op.filters.stripe_payment_intent_id === "pi_f") {
    return op.single
      ? { data: { id: PURCHASE } }
      : { data: [{ id: PURCHASE, amount_cents: 20000, voucher: "voucher_200", application_fee_cents: 1000, fee_collected: FEE_AT_CHARGE, currency: "mxn" }] };
  }
  if (op.table === "wallet_payments" && op.kind === "select") return { data: null };
  return accountTable(true)(op);
}

/** Stripe: the ApplicationFee on Mesita's own account (no Stripe-Account),
 *  everything else on the place's. */
function feeStripe(feeReturned: number, charge?: Record<string, unknown>, calls: string[] = []): StripeCall {
  return (_m, path, _p, opts) => {
    calls.push(path);
    if (path === "application_fees/fee_f") {
      assertEquals(opts?.stripeAccount, undefined);
      return Promise.resolve({ id: "fee_f", amount: 1000, amount_refunded: feeReturned, currency: "mxn" });
    }
    assertEquals(opts?.stripeAccount, ACCT);
    if (path.startsWith("charges/") && charge) return Promise.resolve(charge);
    return Promise.reject(new Error(`unexpected ${path}`));
  };
}

Deno.test("fee: a refund made on the place's own Stripe account returned no application fee, so none is recorded", async () => {
  const fake = fakeAdmin({ table: feeChargeTable, rpc: refundOk });
  const calls: string[] = [];
  const r = await handleConnectEvent(
    { admin: fake.client, stripe: feeStripe(0, undefined, calls), livemode: false },
    event("charge.refunded", { id: "ch_f", payment_intent: "pi_f", amount: 20000, amount_refunded: 20000, currency: "mxn", application_fee: "fee_f" }),
  );
  assertEquals(r, { status: 200, body: { ok: true, purchase_id: PURCHASE, outcome: "applied", status: "refunded", fee_returned_cents: 0 } });
  // The money is refunded on the ledger; the fee is read at Stripe and stays kept.
  assertEquals(fake.rpcs, [{ name: "wallet_refund_purchase", args: { p_purchase_id: PURCHASE, p_amount_refunded: 20000 } }]);
  assertEquals(calls, ["application_fees/fee_f"]);
});

Deno.test("fee: a refund that returned a share of the fee, and the row records exactly what Stripe says", async () => {
  const fake = fakeAdmin({ table: feeChargeTable, rpc: refundOk });
  const r = await handleConnectEvent(
    { admin: fake.client, stripe: feeStripe(250), livemode: false },
    event("charge.refunded", { id: "ch_f", payment_intent: "pi_f", amount: 20000, amount_refunded: 5000, currency: "mxn", application_fee: "fee_f" }),
  );
  assertEquals(r.body.fee_returned_cents, 250);
  assertEquals(fake.rpcs, [
    { name: "wallet_refund_purchase", args: { p_purchase_id: PURCHASE, p_amount_refunded: 5000 } },
    { name: "wallet_fee_returned", args: { p_purchase_id: PURCHASE, p_fee_returned: 250 } },
  ]);
});

Deno.test("fee: a lost dispute returns no application fee; the row keeps what Stripe returned before it, never the disputed share", async () => {
  const lost = dispute("lost", { charge: "ch_f", payment_intent: "pi_f", amount: 20000 });
  const charge = { id: "ch_f", amount: 20000, amount_refunded: 0, currency: "mxn", payment_intent: "pi_f", application_fee: "fee_f" };
  const fake = fakeAdmin({ table: feeChargeTable, rpc: holdRpc });
  const calls: string[] = [];
  const r = await handleConnectEvent({ admin: fake.client, stripe: feeStripe(0, charge, calls), livemode: false }, event("charge.dispute.closed", lost));
  assertEquals(r.body, { ok: true, purchase_id: PURCHASE, outcome: "applied", status: "refunded", reason: "dispute_lost", fee_returned_cents: 0 });
  assertEquals(fake.rpcs.map((c) => c.name), ["wallet_refund_purchase", "wallet_dispute_hold_close"]);
  assertEquals(calls, ["charges/ch_f", "application_fees/fee_f"]);

  // MX$50 was refunded by Mesita first (fee share MX$2.50 returned), then the rest was lost.
  const fake2 = fakeAdmin({ table: feeChargeTable, rpc: holdRpc });
  await handleConnectEvent(
    { admin: fake2.client, stripe: feeStripe(250, { ...charge, amount_refunded: 5000 }), livemode: false },
    event("charge.dispute.closed", dispute("lost", { charge: "ch_f", payment_intent: "pi_f", amount: 15000 })),
  );
  // MESITA-5839: the hold ends before the fee is read.
  assertEquals(fake2.rpcs.map((c) => [c.name, c.args.p_amount_refunded ?? c.args.p_fee_returned ?? null]), [
    ["wallet_refund_purchase", 20000],
    ["wallet_dispute_hold_close", null],
    ["wallet_fee_returned", 250],
  ]);
});

// ── MESITA-5839 (money): on a lost dispute the fee is read only after the
//    hold has ended, so a fee read that fails never keeps the guest's credit
//    held. The event still answers 500; the retry reverses and ends nothing
//    twice (both RPCs are replay-safe, modelled here as SQL answers them) and
//    records the fee. ──────────────────────────────────────────────────────────

Deno.test("fee: lost dispute with the fee read failing ends the hold, answers 500; the retry records the fee and reverses or ends nothing twice", async () => {
  const ledger = { reversed: 0, holdEnded: 0, feeReturned: null as number | null };
  const store = eventRows(feeChargeTable);
  const fake = fakeAdmin({
    table: store.table,
    rpc: (name, args) => {
      if (name === "wallet_refund_purchase") {
        if (ledger.reversed > 0) return { data: { ok: true, outcome: "already_applied", status: "refunded" } };
        ledger.reversed++;
        return refundOk();
      }
      if (name === "wallet_dispute_hold_close") {
        if (ledger.holdEnded > 0) return { data: { ok: true, outcome: "already_closed", freed_cents: 0 } };
        ledger.holdEnded++;
        return { data: { ok: true, outcome: "ended", freed_cents: 20000 } };
      }
      if (name === "wallet_fee_returned") {
        ledger.feeReturned = Math.max(ledger.feeReturned ?? 0, args.p_fee_returned as number);
        return { data: { ok: true } };
      }
      return { data: { ok: true } };
    },
  });
  let feeDown = true;
  const charge = { id: "ch_f", amount: 20000, amount_refunded: 5000, currency: "mxn", payment_intent: "pi_f", application_fee: "fee_f" };
  const stripe: StripeCall = (_m, path) => {
    if (path === "application_fees/fee_f") {
      return feeDown ? Promise.reject(new Error("stripe down")) : Promise.resolve({ id: "fee_f", amount: 1000, amount_refunded: 250, currency: "mxn" });
    }
    if (path === "charges/ch_f") return Promise.resolve(charge);
    return Promise.reject(new Error(`unexpected ${path}`));
  };
  const e = event("charge.dispute.closed", dispute("lost", { charge: "ch_f", payment_intent: "pi_f", amount: 15000 }));

  const first = await handleConnectEvent({ admin: fake.client, stripe, livemode: false }, e);
  assertEquals(first.status, 500);
  assertEquals([ledger.reversed, ledger.holdEnded, ledger.feeReturned], [1, 1, null]);
  assertEquals(fake.rpcs.map((c) => c.name), ["wallet_refund_purchase", "wallet_dispute_hold_close"]);
  assertEquals(store.rows.has(e.id), false);

  feeDown = false;
  const retry = await handleConnectEvent({ admin: fake.client, stripe, livemode: false }, e);
  assertEquals(retry.status, 200);
  assertEquals(retry.body.fee_returned_cents, 250);
  assertEquals([ledger.reversed, ledger.holdEnded, ledger.feeReturned], [1, 1, 250]);
  assertEquals(typeof store.rows.get(e.id)?.processed_at, "string");
});

Deno.test("fee: a fee in another currency than its rows records nothing and leaves a finding on Money issues", async () => {
  const fake = fakeAdmin({ table: feeChargeTable, rpc: refundOk });
  const stripe: StripeCall = (_m, path) =>
    path === "application_fees/fee_f"
      ? Promise.resolve({ id: "fee_f", amount: 50, amount_refunded: 50, currency: "usd" })
      : Promise.reject(new Error(`unexpected ${path}`));
  const r = await handleConnectEvent(
    { admin: fake.client, stripe, livemode: false },
    event("charge.refunded", { id: "ch_f", payment_intent: "pi_f", amount: 20000, amount_refunded: 20000, currency: "mxn", application_fee: "fee_f" }),
  );
  assertEquals(r.status, 200);
  assertEquals(r.body.fee_returned_cents, undefined);
  assertEquals(fake.rpcs.map((c) => c.name), ["wallet_refund_purchase", "wallet_note_finding"]);
  const p = fake.rpcs.find((c) => c.name === "wallet_note_finding")?.args as Record<string, unknown>;
  assertEquals([p.p_check, p.p_subject_kind, p.p_subject_id], ["fee_currency_mismatch", "purchase", PURCHASE]);
  assertEquals((p.p_detail as Record<string, unknown>).fee_currency, "usd");
});

Deno.test("fee: a fee read that fails answers 500 and forgets the event; Stripe's retry records it though the refund is already applied", async () => {
  let down = true;
  const stripe: StripeCall = (_m, path) => {
    if (down) return Promise.reject(new Error("stripe down"));
    return Promise.resolve({ id: path, amount: 1000, amount_refunded: 1000, currency: "mxn" });
  };
  const fake = fakeAdmin({
    table: feeChargeTable,
    rpc: (name) => name === "wallet_refund_purchase" && !down ? { data: { ok: true, outcome: "already_applied" } } : refundOk(),
  });
  const e = event("charge.refunded", { id: "ch_f", payment_intent: "pi_f", amount: 20000, amount_refunded: 20000, currency: "mxn", application_fee: "fee_f" });
  const first = await handleConnectEvent({ admin: fake.client, stripe, livemode: false }, e);
  assertEquals(first.status, 500);
  assertEquals(fake.ops.filter((o) => o.table === "stripe_connect_events" && o.kind === "delete").length, 1);
  down = false;
  const second = await handleConnectEvent({ admin: fake.client, stripe, livemode: false }, e);
  assertEquals(second.body, { ok: true, purchase_id: PURCHASE, outcome: "already_applied", status: null, fee_returned_cents: 1000 });
  assertEquals(fake.rpcs.at(-1), { name: "wallet_fee_returned", args: { p_purchase_id: PURCHASE, p_fee_returned: 1000 } });
});

Deno.test("fee: with collect_fee off a voucher charge has no application fee: no Stripe read, no fee write, the answer as before", async () => {
  const fake = fakeAdmin({ table: feeChargeTable, rpc: refundOk });
  const r = await handleConnectEvent(
    { admin: fake.client, stripe: noStripe, livemode: false },
    event("charge.refunded", { id: "ch_f", payment_intent: "pi_f", amount: 20000, amount_refunded: 20000, currency: "mxn", application_fee: null }),
  );
  assertEquals(r, { status: 200, body: { ok: true, purchase_id: PURCHASE, outcome: "applied", status: "refunded" } });
  assertEquals(fake.rpcs, [{ name: "wallet_refund_purchase", args: { p_purchase_id: PURCHASE, p_amount_refunded: 20000 } }]);
});

// ── account.updated ────────────────────────────────────────────────────────

Deno.test("account.updated out of order: the newer event writes the snapshot, an older one after it is ignored", async () => {
  let last: number | null = null;
  const fake = fakeAdmin({
    table: (op) => {
      if (op.table === "place_payment_accounts" && op.kind === "update") {
        last = (op.payload as { last_event_created: number }).last_event_created;
        return { data: null };
      }
      return accountTable(true, last)(op);
    },
  });
  const deps = { admin: fake.client, stripe: noStripe, livemode: false };
  const newer = await handleConnectEvent(deps, event("account.updated", { id: ACCT, charges_enabled: true, details_submitted: true, payouts_enabled: false, country: "MX", requirements: { currently_due: ["x"] } }, { created: 2_000 }));
  assertEquals(newer.body.outcome, "account_updated");
  const upd = fake.ops.find((o) => o.table === "place_payment_accounts" && o.kind === "update");
  const payload = upd?.payload as Record<string, unknown>;
  assertEquals(payload.charges_enabled, true);
  assertEquals(payload.requirements_due, ["x"]);
  assertEquals(payload.account_country, "MX");
  assertEquals("livemode" in payload, false);
  assertEquals(upd?.filters, { stripe_account_id: ACCT });
  const older = await handleConnectEvent(deps, event("account.updated", { id: ACCT, charges_enabled: false }, { created: 1_500 }));
  assertEquals(older.body.ignored, "stale_account_event");
  assertEquals(fake.ops.filter((o) => o.table === "place_payment_accounts" && o.kind === "update").length, 1);
});

Deno.test("account.updated in the same second as the last one is not dropped: Stripe's account now is applied", async () => {
  const fake = fakeAdmin({ table: accountTable(true, 2_000) });
  const calls: string[] = [];
  const stripe: StripeCall = (m, path) => {
    calls.push(`${m} ${path}`);
    return Promise.resolve({ id: ACCT, charges_enabled: false, details_submitted: true, payouts_enabled: false, country: "MX", requirements: { currently_due: ["x"] } });
  };
  // The event itself says nothing was submitted: the snapshot read now wins.
  const r = await handleConnectEvent({ admin: fake.client, stripe, livemode: false }, event("account.updated", { id: ACCT, charges_enabled: false, details_submitted: false }, { created: 2_000 }));
  assertEquals(r.body.outcome, "account_updated");
  assertEquals(calls, [`GET accounts/${ACCT}`]);
  const upd = fake.ops.find((o) => o.table === "place_payment_accounts" && o.kind === "update");
  assertEquals((upd?.payload as Record<string, unknown>).requirements_due, ["x"]);
});

// MESITA-7108: the place's other accounts.
function otherAccount(status: "pending" | "archived") {
  return (op: FakeOp): FakeResult =>
    op.table === "place_payment_accounts_other" && op.kind === "select"
      ? { data: { stripe_account_id: ACCT, place_id: PLACE, livemode: false, status, owner_id: "o" } }
      : { data: null };
}

Deno.test("account.updated on an archived account changes nothing and asks Stripe nothing", async () => {
  const fake = fakeAdmin({ table: otherAccount("archived") });
  const r = await handleConnectEvent({ admin: fake.client, stripe: noStripe, livemode: false }, event("account.updated", { id: ACCT, charges_enabled: true }));
  assertEquals(r.body.ignored, "archived_account");
  assertEquals([fake.ops.filter((o) => o.kind !== "select").length, fake.rpcs.length], [0, 0]);
});

Deno.test("account.updated on a pending account swaps it in only when Stripe says now that it charges", async () => {
  for (const charges of [false, true]) {
    const fake = fakeAdmin({ table: otherAccount("pending"), rpc: () => ({ data: { ok: true, place_id: PLACE } }) });
    const stripe: StripeCall = (_m, path) => path === `accounts/${ACCT}` ? Promise.resolve({ id: ACCT, charges_enabled: charges, details_submitted: true, country: "MX" }) : Promise.reject(new Error("domains"));
    // The event says the opposite: Stripe's answer now decides.
    const r = await handleConnectEvent({ admin: fake.client, stripe, livemode: false }, event("account.updated", { id: ACCT, charges_enabled: !charges }));
    assertEquals([r.status, r.body.outcome], [200, charges ? "account_promoted" : "account_pending"]);
    assertEquals(fake.rpcs.map((c) => [c.name, c.args.p_stripe_account_id]), charges ? [["place_payment_account_promote", ACCT]] : []);
  }
});

Deno.test("an archived account's money events reach the ledger as the current account's do", async () => {
  const run = async (rest: (op: FakeOp) => FakeResult) => {
    const store = eventRows(rest);
    const fake = fakeAdmin({ table: store.table, lenient: true });
    const r = await handleConnectEvent({ admin: fake.client, stripe: noStripe, livemode: false }, event("payment_intent.payment_failed", { id: "pi_1", metadata: {} }));
    return { status: r.status, body: { ...r.body, event: undefined }, rpcs: fake.rpcs.map((c) => c.name), events: store.rows.size };
  };
  const now = await run(accountTable(true));
  assertEquals(now.events, 1);
  assertEquals(await run(otherAccount("archived")), now);
});

Deno.test("an event type outside the handled ones is acknowledged and ignored", async () => {
  const fake = fakeAdmin({ table: accountTable(true) });
  const r = await handleConnectEvent({ admin: fake.client, stripe: noStripe, livemode: false }, event("charge.dispute.funds_withdrawn", {}));
  assertEquals(r.body.ignored, "unhandled");
});

// ── charge.dispute.* (MESITA-3460) ─────────────────────────────────────────

/** A fake Stripe on the place's account: the charge's current state, and
 *  the disputes listed on it. Every call must name the connected account. */
function disputeStripe(charge: Record<string, unknown>, disputes: Record<string, unknown>[] = [], calls: string[] = []): StripeCall {
  return (_m, path, _p, opts) => {
    calls.push(path);
    assertEquals(opts?.stripeAccount, ACCT);
    if (path.startsWith("charges/")) return Promise.resolve(charge);
    if (path === "disputes") return Promise.resolve({ data: disputes });
    return Promise.reject(new Error(`unexpected ${path}`));
  };
}

/** The ledger: pi_d is the payment, pi_v the voucher purchase. */
function ledgerTable(op: FakeOp): FakeResult {
  if (op.table === "wallet_payments" && op.kind === "select") return { data: op.filters.stripe_payment_intent_id === "pi_d" ? { id: PAYMENT } : null };
  if (op.table === "wallet_purchases" && op.kind === "select") return { data: op.filters.stripe_payment_intent_id === "pi_v" ? { id: PURCHASE } : null };
  return accountTable(true)(op);
}

const refundOk = () => ({ data: { ok: true, outcome: "applied", status: "refunded" } });

function dispute(status: string, extra: Record<string, unknown> = {}): Record<string, unknown> {
  return { id: "dp_1", object: "dispute", charge: "ch_d", payment_intent: "pi_d", amount: 10000, status, ...extra };
}

for (const [type, status] of [["charge.dispute.created", "needs_response"], ["charge.dispute.closed", "won"], ["charge.dispute.closed", "warning_closed"]]) {
  Deno.test(`dispute: ${type} ${status} logs only; no Stripe read, no RPC`, async () => {
    const fake = fakeAdmin({ table: ledgerTable, rpc: refundOk });
    const r = await handleConnectEvent({ admin: fake.client, stripe: noStripe, livemode: false }, event(type, dispute(status)));
    assertEquals(r, { status: 200, body: { ok: true, outcome: "dispute_logged", dispute_status: status } });
    assertEquals(fake.rpcs, []);
    // pi_d is a tab payment (wallet_payments), never a voucher: nothing is flagged (MESITA-5138).
    assertEquals(fake.ops.some((o) => o.table === "wallet_purchases" && o.kind === "update"), false);
  });
}

// ── MESITA-5138: a dispute flags the voucher purchase itself, win or lose,
//    open or closed — Admin reads dispute_status/disputed_at straight off
//    wallet_purchases, never waiting on a lost-dispute refund. ─────────────

/** pi_v's one voucher purchase, as the list query purchasesByPaymentIntent
 *  runs (no maybeSingle): a basket of one. */
function voucherListTable(op: FakeOp): FakeResult {
  if (op.table === "wallet_purchases" && op.kind === "select" && op.filters.stripe_payment_intent_id === "pi_v" && !op.single) {
    return { data: [{ id: PURCHASE, amount_cents: 20000, voucher: "voucher_5000" }] };
  }
  return ledgerTable(op);
}

for (const [type, status] of [["charge.dispute.created", "needs_response"], ["charge.dispute.closed", "won"], ["charge.dispute.closed", "warning_closed"]]) {
  Deno.test(`dispute: ${type} ${status} on a voucher purchase flags dispute_status and disputed_at`, async () => {
    const fake = fakeAdmin({ table: voucherListTable, rpc: refundOk });
    const r = await handleConnectEvent(
      { admin: fake.client, stripe: noStripe, livemode: false },
      event(type, dispute(status, { charge: "ch_v", payment_intent: "pi_v" })),
    );
    assertEquals(r.body.outcome, "dispute_logged");
    // MESITA-5578: no refund RPC; only the hold's own (pinned below).
    assertEquals(fake.rpcs.filter((c) => !c.name.startsWith("wallet_dispute_hold_")), []);
    const upd = fake.ops.find((o) => o.table === "wallet_purchases" && o.kind === "update");
    assertEquals(upd?.filters, { "id:in": [PURCHASE] });
    assertEquals(upd?.payload, { dispute_status: status, disputed_at: new Date(1_800_000_000 * 1000).toISOString() });
  });
}

Deno.test("dispute: lost on a voucher purchase flags dispute_status 'lost' too, alongside the refund", async () => {
  const fake = fakeAdmin({ table: voucherListTable, rpc: refundOk });
  const stripe = disputeStripe({ id: "ch_v", amount: 20000, amount_refunded: 0, payment_intent: "pi_v" });
  const r = await handleConnectEvent(
    { admin: fake.client, stripe, livemode: false },
    event("charge.dispute.closed", dispute("lost", { charge: "ch_v", payment_intent: "pi_v", amount: 20000 })),
  );
  assertEquals(r.body.purchase_id, PURCHASE);
  assertEquals(fake.rpcs[0], { name: "wallet_refund_purchase", args: { p_purchase_id: PURCHASE, p_amount_refunded: 20000, p_reason: "dispute_lost" } });
  const upd = fake.ops.find((o) => o.table === "wallet_purchases" && o.kind === "update" && "dispute_status" in (o.payload as object));
  assertEquals(upd?.payload, { dispute_status: "lost", disputed_at: new Date(1_800_000_000 * 1000).toISOString() });
});

Deno.test("dispute: a dispute with no payment_intent and no status is never flagged", async () => {
  const fake = fakeAdmin({ table: voucherListTable, rpc: refundOk });
  const r = await handleConnectEvent(
    { admin: fake.client, stripe: noStripe, livemode: false },
    event("charge.dispute.created", { id: "dp_2", object: "dispute", charge: "ch_v", payment_intent: null, amount: 1000, status: null }),
  );
  assertEquals(r.body.outcome, "dispute_logged");
  assertEquals(fake.ops.some((o) => o.table === "wallet_purchases" && o.kind === "update"), false);
  assertEquals(fake.rpcs, []);
});

// ── MESITA-5578: while a voucher purchase is disputed, the guest's credit at
//    the place is held. The receiver only says which dispute and which
//    PaymentIntent; the amount and the lock are SQL's (pgTAP:
//    wallet_dispute_hold.test.sql and wallet_dispute_hold_concurrent.test.sql).

const holdRpc = (name: string) => {
  if (name === "wallet_dispute_hold_open") return { data: { ok: true, outcome: "held", held_cents: 22000, face_cents: 22000 } };
  if (name === "wallet_dispute_hold_close") return { data: { ok: true, outcome: "released", freed_cents: 22000 } };
  return refundOk();
};
const voucherDispute = (status: string) => dispute(status, { charge: "ch_v", payment_intent: "pi_v", amount: 20000 });

Deno.test("dispute hold: created on a voucher purchase opens the hold by the dispute's id and says what it held", async () => {
  const fake = fakeAdmin({ table: voucherListTable, rpc: holdRpc });
  const r = await handleConnectEvent({ admin: fake.client, stripe: noStripe, livemode: false }, event("charge.dispute.created", voucherDispute("needs_response")));
  assertEquals(r, { status: 200, body: { ok: true, outcome: "dispute_logged", dispute_status: "needs_response", hold: "held", held_cents: 22000 } });
  assertEquals(fake.rpcs, [{ name: "wallet_dispute_hold_open", args: { p_dispute_id: "dp_1", p_payment_intent: "pi_v" } }]);
});

for (const status of ["won", "warning_closed", "charge_refunded"]) {
  Deno.test(`dispute hold: closed ${status} releases the hold and moves no credit`, async () => {
    const fake = fakeAdmin({ table: voucherListTable, rpc: holdRpc });
    const r = await handleConnectEvent({ admin: fake.client, stripe: noStripe, livemode: false }, event("charge.dispute.closed", voucherDispute(status)));
    assertEquals(r.body.hold, "released");
    assertEquals(fake.rpcs, [{ name: "wallet_dispute_hold_close", args: { p_dispute_id: "dp_1", p_payment_intent: "pi_v", p_outcome: "released" } }]);
  });
}

Deno.test("dispute hold: lost runs the reversal first, then ends the hold", async () => {
  const fake = fakeAdmin({ table: voucherListTable, rpc: holdRpc });
  const stripe = disputeStripe({ id: "ch_v", amount: 20000, amount_refunded: 0, payment_intent: "pi_v" });
  const r = await handleConnectEvent({ admin: fake.client, stripe, livemode: false }, event("charge.dispute.closed", voucherDispute("lost")));
  assertEquals(r.status, 200);
  assertEquals(fake.rpcs, [
    { name: "wallet_refund_purchase", args: { p_purchase_id: PURCHASE, p_amount_refunded: 20000, p_reason: "dispute_lost" } },
    { name: "wallet_dispute_hold_close", args: { p_dispute_id: "dp_1", p_payment_intent: "pi_v", p_outcome: "ended" } },
  ]);
});

Deno.test("dispute hold: a dispute on a bill's payment holds nothing", async () => {
  for (const [type, status] of [["charge.dispute.created", "needs_response"], ["charge.dispute.closed", "won"]]) {
    const fake = fakeAdmin({ table: ledgerTable, rpc: holdRpc });
    const r = await handleConnectEvent({ admin: fake.client, stripe: noStripe, livemode: false }, event(type, dispute(status)));
    assertEquals(r.body, { ok: true, outcome: "dispute_logged", dispute_status: status });
    assertEquals(fake.rpcs, []);
  }
  const fake = fakeAdmin({ table: ledgerTable, rpc: holdRpc });
  const stripe = disputeStripe({ id: "ch_d", amount: 10000, amount_refunded: 0, payment_intent: "pi_d" });
  await handleConnectEvent({ admin: fake.client, stripe, livemode: false }, event("charge.dispute.closed", dispute("lost")));
  assertEquals(fake.rpcs.map((c) => c.name), ["wallet_refund_payment"]);
});

Deno.test("dispute hold: the same created event twice opens the hold once (the replay guard)", async () => {
  const store = eventRows(voucherListTable);
  const fake = fakeAdmin({ table: store.table, rpc: holdRpc });
  const e = event("charge.dispute.created", voucherDispute("needs_response"));
  await handleConnectEvent({ admin: fake.client, stripe: noStripe, livemode: false }, e);
  const again = await handleConnectEvent({ admin: fake.client, stripe: noStripe, livemode: false }, e);
  assertEquals(again.body.ignored, "replay");
  assertEquals(fake.rpcs.length, 1);
});

Deno.test("dispute hold: a hold that cannot be written answers 500 and forgets the event, so Stripe retries", async () => {
  for (const rpc of [() => ({ error: { message: "deadlock detected" } }), () => ({ data: { ok: false, code: "bad_request" } })]) {
    const fake = fakeAdmin({ table: voucherListTable, rpc });
    const e = event("charge.dispute.created", voucherDispute("needs_response"));
    const r = await handleConnectEvent({ admin: fake.client, stripe: noStripe, livemode: false }, e);
    assertEquals(r.status, 500);
    assertEquals(fake.ops.find((o) => o.table === "stripe_connect_events" && o.kind === "delete")?.filters, { id: e.id });
  }
});

Deno.test("dispute hold: a lost dispute whose hold cannot be ended answers 500 after the reversal; the retry is safe", async () => {
  const fake = fakeAdmin({
    table: voucherListTable,
    rpc: (name) => name === "wallet_dispute_hold_close" ? { error: { message: "timeout" } } : refundOk(),
  });
  const stripe = disputeStripe({ id: "ch_v", amount: 20000, amount_refunded: 0, payment_intent: "pi_v" });
  const r = await handleConnectEvent({ admin: fake.client, stripe, livemode: false }, event("charge.dispute.closed", voucherDispute("lost")));
  assertEquals(r.status, 500);
  assertEquals(fake.rpcs.map((c) => c.name), ["wallet_refund_purchase", "wallet_dispute_hold_close"]);
});

// ── MESITA-5644: a lost dispute is two writes, the reversal and the end of the
//    hold. A delivery that died between them left its event row unprocessed
//    (no answer, no catch, no forget); Stripe's retry must finish it, never
//    read it as a replay. ─────────────────────────────────────────────────────

Deno.test("dispute hold: a lost dispute that died after the reversal is finished by Stripe's retry: the hold ends, the reversal runs once", async () => {
  // What the first delivery left: the event row unprocessed, the reversal
  // applied, the hold still open.
  const state = { hold: "held" };
  const store = eventRows(voucherListTable);
  const fake = fakeAdmin({
    table: store.table,
    rpc: (name) => {
      // The refund RPC is replay-safe: the same cumulative amount again is already_applied.
      if (name === "wallet_refund_purchase") return { data: { ok: true, outcome: "already_applied", status: "refunded" } };
      if (name === "wallet_dispute_hold_close") {
        state.hold = "ended";
        return { data: { ok: true, outcome: "ended", freed_cents: 0 } };
      }
      return { data: { ok: true } };
    },
  });
  const stripe = disputeStripe({ id: "ch_v", amount: 20000, amount_refunded: 0, payment_intent: "pi_v" });
  const e = event("charge.dispute.closed", voucherDispute("lost"));
  store.rows.set(e.id, dead());

  const retry = await handleConnectEvent({ admin: fake.client, stripe, livemode: false }, e);
  assertEquals(retry.status, 200);
  assertEquals(retry.body.outcome, "already_applied");
  assertEquals(state.hold, "ended");
  assertEquals(fake.rpcs, [
    { name: "wallet_refund_purchase", args: { p_purchase_id: PURCHASE, p_amount_refunded: 20000, p_reason: "dispute_lost" } },
    { name: "wallet_dispute_hold_close", args: { p_dispute_id: "dp_1", p_payment_intent: "pi_v", p_outcome: "ended" } },
  ]);
  assertEquals(typeof store.rows.get(e.id)?.processed_at, "string");

  // Once it finished, the same event again is a replay and moves nothing.
  const again = await handleConnectEvent({ admin: fake.client, stripe, livemode: false }, e);
  assertEquals(again.body, { ok: true, ignored: "replay" });
  assertEquals(fake.rpcs.length, 2);
});

Deno.test("dispute hold: a won close that died before it released the hold is finished by the retry", async () => {
  const store = eventRows(voucherListTable);
  const fake = fakeAdmin({ table: store.table, rpc: holdRpc });
  const e = event("charge.dispute.closed", voucherDispute("won"));
  store.rows.set(e.id, dead());
  const retry = await handleConnectEvent({ admin: fake.client, stripe: noStripe, livemode: false }, e);
  assertEquals(retry.body.hold, "released");
  assertEquals(fake.rpcs, [{ name: "wallet_dispute_hold_close", args: { p_dispute_id: "dp_1", p_payment_intent: "pi_v", p_outcome: "released" } }]);
  assertEquals(typeof store.rows.get(e.id)?.processed_at, "string");
});

Deno.test("dispute hold: a retry that fails again forgets the event, so the next one runs from the start", async () => {
  const store = eventRows(voucherListTable);
  const fake = fakeAdmin({ table: store.table, rpc: () => ({ error: { message: "timeout" } }) });
  const e = event("charge.dispute.closed", voucherDispute("won"));
  store.rows.set(e.id, dead());
  const retry = await handleConnectEvent({ admin: fake.client, stripe: noStripe, livemode: false }, e);
  assertEquals(retry.status, 500);
  assertEquals(store.rows.has(e.id), false);
});

Deno.test("an unfinished event of any type: a dead one is run again, a fresh one answers 409 and runs nothing; an unreadable row answers 500 and is kept", async () => {
  const store = eventRows(voucherListTable);
  const fake = fakeAdmin({ table: store.table, rpc: holdRpc });
  const working = event("charge.dispute.created", voucherDispute("needs_response"));
  store.rows.set(working.id, fresh());
  const busy = await handleConnectEvent({ admin: fake.client, stripe: noStripe, livemode: false }, working);
  assertEquals(busy, { status: 409, body: { ok: false, code: "replay_in_progress", event_id: working.id } });
  assertEquals(fake.rpcs, []);
  assertEquals(store.rows.get(working.id)?.processed_at, null);

  // The same event once its delivery is past the window: it died; the retry opens the hold.
  store.rows.set(working.id, dead());
  const retry = await handleConnectEvent({ admin: fake.client, stripe: noStripe, livemode: false }, working);
  assertEquals(retry.status, 200);
  assertEquals(fake.rpcs.map((c) => c.name), ["wallet_dispute_hold_open"]);
  assertEquals(typeof store.rows.get(working.id)?.processed_at, "string");

  const blind = fakeAdmin({
    table: (op) => {
      if (op.table === "stripe_connect_events" && op.kind === "insert") return { error: { code: "23505", message: "duplicate key" } };
      if (op.table === "stripe_connect_events" && op.kind === "select") return { error: { message: "timeout" } };
      return voucherListTable(op);
    },
  });
  const r = await handleConnectEvent({ admin: blind.client, stripe: noStripe, livemode: false }, event("charge.dispute.closed", voucherDispute("lost")));
  assertEquals([r.status, r.body.reason], [500, "event_read"]);
  assertEquals(blind.rpcs, []);
  assertEquals(blind.ops.some((o) => o.table === "stripe_connect_events" && o.kind === "delete"), false);
});

Deno.test("dispute: lost on a payment reads the charge on the place's account and refunds the whole charge as dispute_lost", async () => {
  const calls: string[] = [];
  const fake = fakeAdmin({ table: ledgerTable, rpc: refundOk });
  const stripe = disputeStripe({ id: "ch_d", amount: 10000, amount_refunded: 0, payment_intent: "pi_d" }, [], calls);
  const r = await handleConnectEvent({ admin: fake.client, stripe, livemode: false }, event("charge.dispute.closed", dispute("lost")));
  assertEquals(r, { status: 200, body: { ok: true, payment_id: PAYMENT, outcome: "applied", status: "refunded", reason: "dispute_lost" } });
  assertEquals(calls, ["charges/ch_d"]);
  assertEquals(fake.rpcs, [{ name: "wallet_refund_payment", args: { p_payment_id: PAYMENT, p_amount_refunded: 10000, p_reason: "dispute_lost" } }]);
});

Deno.test("dispute: lost on a voucher purchase goes to wallet_refund_purchase", async () => {
  const fake = fakeAdmin({ table: ledgerTable, rpc: refundOk });
  const stripe = disputeStripe({ id: "ch_v", amount: 20000, amount_refunded: 0, payment_intent: "pi_v" });
  const r = await handleConnectEvent({ admin: fake.client, stripe, livemode: false }, event("charge.dispute.closed", dispute("lost", { charge: "ch_v", payment_intent: "pi_v", amount: 20000 })));
  assertEquals(r.body.purchase_id, PURCHASE);
  assertEquals(fake.rpcs, [
    { name: "wallet_refund_purchase", args: { p_purchase_id: PURCHASE, p_amount_refunded: 20000, p_reason: "dispute_lost" } },
    // MESITA-5578: a purchase's lost dispute ends its hold after the reversal.
    { name: "wallet_dispute_hold_close", args: { p_dispute_id: "dp_1", p_payment_intent: "pi_v", p_outcome: "ended" } },
  ]);
});

Deno.test("dispute: lost after a partial refund adds the disputed amount to Stripe's current amount_refunded, capped at the charge", async () => {
  const fake = fakeAdmin({ table: ledgerTable, rpc: refundOk });
  // MX$30 refunded already; the dispute is for the MX$70 left.
  const stripe = disputeStripe({ id: "ch_d", amount: 10000, amount_refunded: 3000, payment_intent: "pi_d" });
  await handleConnectEvent({ admin: fake.client, stripe, livemode: false }, event("charge.dispute.closed", dispute("lost", { amount: 7000 })));
  assertEquals(fake.rpcs[0].args.p_amount_refunded, 10000);
  // A dispute that names the full amount after a refund never passes the charge.
  const fake2 = fakeAdmin({ table: ledgerTable, rpc: refundOk });
  await handleConnectEvent({ admin: fake2.client, stripe, livemode: false }, event("charge.dispute.closed", dispute("lost", { amount: 10000 })));
  assertEquals(fake2.rpcs[0].args.p_amount_refunded, 10000);
});

Deno.test("dispute: a partial dispute amount refunds only that amount", async () => {
  const fake = fakeAdmin({ table: ledgerTable, rpc: refundOk });
  const stripe = disputeStripe({ id: "ch_d", amount: 10000, amount_refunded: 0, payment_intent: "pi_d" });
  await handleConnectEvent({ admin: fake.client, stripe, livemode: false }, event("charge.dispute.closed", dispute("lost", { amount: 4000 })));
  assertEquals(fake.rpcs[0].args.p_amount_refunded, 4000);
});

Deno.test("dispute: a refund arriving after the lost dispute still counts what the dispute took", async () => {
  const calls: string[] = [];
  const fake = fakeAdmin({ table: ledgerTable, rpc: refundOk });
  // MX$40 lost to the dispute, then the place refunds MX$20 of the rest.
  const stripe = disputeStripe({}, [{ id: "dp_1", status: "lost", amount: 4000 }], calls);
  const r = await handleConnectEvent(
    { admin: fake.client, stripe, livemode: false },
    event("charge.refunded", { id: "ch_d", payment_intent: "pi_d", amount: 10000, amount_refunded: 2000, disputed: true }),
  );
  assertEquals(r.status, 200);
  assertEquals(calls, ["disputes"]);
  assertEquals(fake.rpcs, [{ name: "wallet_refund_payment", args: { p_payment_id: PAYMENT, p_amount_refunded: 6000 } }]);
});

Deno.test("dispute: the same lost event twice runs the refund once (the replay guard)", async () => {
  // The event's row is kept as the database keeps it: the first delivery
  // finished, so its processed_at is set (MESITA-5644 reads it).
  const fake = fakeAdmin({ table: eventRows(ledgerTable).table, rpc: refundOk });
  const stripe = disputeStripe({ id: "ch_d", amount: 10000, amount_refunded: 0, payment_intent: "pi_d" });
  const e = event("charge.dispute.closed", dispute("lost"));
  await handleConnectEvent({ admin: fake.client, stripe, livemode: false }, e);
  const again = await handleConnectEvent({ admin: fake.client, stripe, livemode: false }, e);
  assertEquals(again.body.ignored, "replay");
  assertEquals(fake.rpcs.length, 1);
});

Deno.test("dispute: no payment_intent on the dispute falls back to the charge's own", async () => {
  const fake = fakeAdmin({ table: ledgerTable, rpc: refundOk });
  const stripe = disputeStripe({ id: "ch_d", amount: 10000, amount_refunded: 0, payment_intent: "pi_d" });
  const r = await handleConnectEvent({ admin: fake.client, stripe, livemode: false }, event("charge.dispute.closed", dispute("lost", { payment_intent: null })));
  assertEquals(r.body.payment_id, PAYMENT);
  assertEquals(fake.rpcs[0].name, "wallet_refund_payment");
});

Deno.test("dispute: a Stripe read failure answers 500 and forgets the event, so Stripe retries; no RPC", async () => {
  const fake = fakeAdmin({ table: ledgerTable, rpc: refundOk });
  const stripe: StripeCall = () => Promise.reject(new Error("stripe 503"));
  const e = event("charge.dispute.closed", dispute("lost"));
  const r = await handleConnectEvent({ admin: fake.client, stripe, livemode: false }, e);
  assertEquals(r.status, 500);
  assertEquals(r.body.code, "settle_failed");
  assertEquals(fake.rpcs, []);
  assertEquals(fake.ops.find((o) => o.table === "stripe_connect_events" && o.kind === "delete")?.filters, { id: e.id });
});

Deno.test("dispute: an RPC refusal answers 500 too", async () => {
  const fake = fakeAdmin({ table: ledgerTable, rpc: () => ({ data: { ok: false, code: "refused" } }) });
  const stripe = disputeStripe({ id: "ch_d", amount: 10000, amount_refunded: 0, payment_intent: "pi_d" });
  const r = await handleConnectEvent({ admin: fake.client, stripe, livemode: false }, event("charge.dispute.closed", dispute("lost")));
  assertEquals(r.status, 500);
});

Deno.test("dispute: a lost charge no row names is acknowledged as dispute_unmatched", async () => {
  const fake = fakeAdmin({ table: ledgerTable, rpc: refundOk });
  const stripe = disputeStripe({ id: "ch_x", amount: 500, amount_refunded: 0, payment_intent: "pi_x" });
  const r = await handleConnectEvent({ admin: fake.client, stripe, livemode: false }, event("charge.dispute.closed", dispute("lost", { charge: "ch_x", payment_intent: null })));
  assertEquals(r, { status: 200, body: { ok: true, ignored: "dispute_unmatched" } });
  assertEquals(fake.rpcs, []);
});

// ── payment_intent.* (MESITA-3568: an in-app card part) ────────────────────

function paymentRow(sessionId: string | null) {
  return (op: FakeOp): FakeResult => {
    if (op.table === "wallet_payments" && op.kind === "select") return { data: { id: PAYMENT, stripe_checkout_session_id: sessionId } };
    return accountTable(true)(op);
  };
}

Deno.test("pi: a PaymentIntent without Mesita's metadata (the place's own sale) is 200 ignored, no ledger read", async () => {
  const fake = fakeAdmin({ table: accountTable(true) });
  const r = await handleConnectEvent({ admin: fake.client, stripe: noStripe, livemode: false }, event("payment_intent.succeeded", { id: "pi_own", metadata: {} }));
  assertEquals(r, { status: 200, body: { ok: true, ignored: "not_mesita" } });
  assertEquals(fake.rpcs, []);
  assertEquals(fake.ops.filter((o) => o.table === "wallet_payments").length, 0);
});

Deno.test("pi: succeeded settles the payment its metadata names, once across a replay", async () => {
  const store = eventRows(paymentRow(null));
  const fake = fakeAdmin({
    table: store.table,
    rpc: () => ({ data: { ok: true, outcome: "paid" } }),
  });
  const e = event("payment_intent.succeeded", { id: "pi_tab", metadata: { mesita_kind: "wallet_payment", payment_id: PAYMENT } });
  const first = await handleConnectEvent({ admin: fake.client, stripe: noStripe, livemode: false }, e);
  assertEquals(first.body, { ok: true, payment_id: PAYMENT, outcome: "paid" });
  const again = await handleConnectEvent({ admin: fake.client, stripe: noStripe, livemode: false }, e);
  assertEquals(again.body.ignored, "replay");
  assertEquals(fake.rpcs, [{ name: "wallet_settle_payment", args: { p_payment_id: PAYMENT, p_payment_intent: "pi_tab" } }]);
});

Deno.test("pi: a card bill's succeeded stores Stripe's fee on its wallet_payments row, once (MESITA-6656)", async () => {
  const store = eventRows((op) => {
    if (op.table === "wallet_payments" && op.kind === "select" && op.filters.stripe_payment_intent_id === "pi_bill") {
      return { data: [{ id: PAYMENT, card_cents: 600_00, tip_cents: 60_00, stripe_fee_cents: null }] };
    }
    if (op.table === "wallet_payments" && op.kind === "update") return { data: null };
    return paymentRow(null)(op);
  });
  const fake = fakeAdmin({ table: store.table, rpc: () => ({ data: { ok: true, outcome: "paid" } }) });
  const calls: string[] = [];
  const stripe: StripeCall = (_m, path, _b, opts) => {
    calls.push(`${path}@${opts?.stripeAccount ?? ""}`);
    return Promise.resolve({
      id: "pi_bill",
      latest_charge: { id: "ch_bill", balance_transaction: { currency: "mxn", fee_details: [{ amount: 2_676, currency: "mxn", type: "stripe_fee" }, { amount: 428, currency: "mxn", type: "tax" }] } },
    });
  };
  const e = event("payment_intent.succeeded", { id: "pi_bill", metadata: { mesita_kind: "wallet_payment", payment_id: PAYMENT } });
  const r = await handleConnectEvent({ admin: fake.client, stripe, livemode: false }, e);
  assertEquals(r.body, { ok: true, payment_id: PAYMENT, outcome: "paid" });
  const upd = fake.ops.filter((o) => o.table === "wallet_payments" && o.kind === "update");
  assertEquals(upd.length, 1);
  assertEquals(upd[0].payload, { stripe_fee_cents: 3_104, stripe_fee_currency: "mxn", stripe_fee_payer: "account" });
  assertEquals(upd[0].filters, { id: PAYMENT, "stripe_fee_cents:is": null });
  assertEquals(calls.length, 1);
  assert(calls[0].startsWith("payment_intents/pi_bill@"));
});

Deno.test("pi: canceled releases an in-app payment, but leaves a Checkout's own PI to checkout.session.expired", async () => {
  const inApp = fakeAdmin({ table: paymentRow(null), rpc: () => ({ data: { ok: true, outcome: "released" } }) });
  const r = await handleConnectEvent({ admin: inApp.client, stripe: noStripe, livemode: false }, event("payment_intent.canceled", { id: "pi_tab", metadata: { mesita_kind: "wallet_payment", payment_id: PAYMENT } }));
  assertEquals(r.body.outcome, "released");
  assertEquals(inApp.rpcs, [{ name: "wallet_release_payment", args: { p_payment_id: PAYMENT, p_status: "failed", p_error: "pi_canceled" } }]);

  const checkout = fakeAdmin({ table: paymentRow("cs_1") });
  const c = await handleConnectEvent({ admin: checkout.client, stripe: noStripe, livemode: false }, event("payment_intent.canceled", { id: "pi_cs", metadata: { mesita_kind: "wallet_payment", payment_id: PAYMENT } }));
  assertEquals(c.body.ignored, "checkout_owns_it");
  assertEquals(checkout.rpcs, []);
});

Deno.test("pi: payment_failed is logged only; the hold stays for a retry", async () => {
  const fake = fakeAdmin({ table: paymentRow(null) });
  const r = await handleConnectEvent({ admin: fake.client, stripe: noStripe, livemode: false }, event("payment_intent.payment_failed", { id: "pi_tab", metadata: { mesita_kind: "wallet_payment", payment_id: PAYMENT }, last_payment_error: { code: "card_declined" } }));
  assertEquals(r.body.outcome, "payment_failed_logged");
  assertEquals(fake.rpcs, []);
});

// ── payment_intent.* for a voucher bought with a saved card (MESITA-3552) ──

function purchaseRow(sessionId: string | null) {
  return (op: FakeOp): FakeResult => {
    if (op.table === "wallet_purchases" && op.kind === "select") {
      return {
        data: {
          id: PURCHASE, status: "open", consumer_id: "c", place_id: PLACE, voucher: "voucher_200", amount_cents: 20000, bonus_cents: 0,
          stripe_account_id: ACCT, stripe_checkout_session_id: sessionId, stripe_payment_intent_id: "pi_v", created_at: "2026-11-09T00:00:00Z",
        },
      };
    }
    return accountTable(true)(op);
  };
}

Deno.test("voucher pi: succeeded credits the purchase its metadata names with its hour, once across a replay", async () => {
  const store = eventRows(purchaseRow(null));
  const fake = fakeAdmin({
    table: store.table,
    rpc: () => ({ data: { ok: true, outcome: "credited" } }),
  });
  const e = event("payment_intent.succeeded", { id: "pi_v", metadata: { mesita_kind: "wallet_voucher", purchase_id: PURCHASE, voucher: "voucher_200" } });
  const first = await handleConnectEvent({ admin: fake.client, stripe: noStripe, livemode: false }, e);
  assertEquals(first.body, { ok: true, purchase_id: PURCHASE, outcome: "credited" });
  const again = await handleConnectEvent({ admin: fake.client, stripe: noStripe, livemode: false }, e);
  assertEquals(again.body.ignored, "replay");
  assertEquals(fake.rpcs.filter((x) => x.name === "wallet_credit_purchase"), [{
    name: "wallet_credit_purchase",
    args: { p_purchase_id: PURCHASE, p_payment_intent: "pi_v", p_available_at: new Date(1_800_000_000 * 1000).toISOString(), p_bonus_available_at: new Date((1_800_000_000 + 10800) * 1000).toISOString() },
  }]);
});

Deno.test("voucher pi: canceled fails a saved-card purchase; a Checkout voucher's own PI is left to checkout.session.*", async () => {
  const inApp = fakeAdmin({ table: purchaseRow(null) });
  const r = await handleConnectEvent({ admin: inApp.client, stripe: noStripe, livemode: false }, event("payment_intent.canceled", { id: "pi_v", metadata: { mesita_kind: "wallet_voucher", purchase_id: PURCHASE } }));
  assertEquals(r.body.outcome, "released");
  const upd = inApp.ops.find((o) => o.table === "wallet_purchases" && o.kind === "update");
  assertEquals((upd?.payload as { status?: string }).status, "failed");
  assertEquals(upd?.filters, { id: PURCHASE, "status:in": ["opening", "open"] });
  assertEquals(inApp.rpcs, []);

  const checkout = fakeAdmin({ table: purchaseRow("cs_v") });
  for (const type of ["payment_intent.succeeded", "payment_intent.canceled"]) {
    const c = await handleConnectEvent({ admin: checkout.client, stripe: noStripe, livemode: false }, event(type, { id: "pi_v", metadata: { mesita_kind: "wallet_voucher", purchase_id: PURCHASE } }));
    assertEquals(c.body.ignored, "checkout_owns_it");
  }
  assertEquals(checkout.rpcs, []);
  assertEquals(checkout.ops.filter((o) => o.table === "wallet_purchases" && o.kind === "update").length, 0);
});

Deno.test("voucher pi: payment_failed is logged only", async () => {
  const fake = fakeAdmin({ table: purchaseRow(null) });
  const r = await handleConnectEvent({ admin: fake.client, stripe: noStripe, livemode: false }, event("payment_intent.payment_failed", { id: "pi_v", metadata: { mesita_kind: "wallet_voucher", purchase_id: PURCHASE }, last_payment_error: { decline_code: "insufficient_funds" } }));
  assertEquals(r.body.outcome, "payment_failed_logged");
  assertEquals(fake.rpcs, []);
  assertEquals(fake.ops.filter((o) => o.table === "wallet_purchases" && o.kind === "update").length, 0);
});

// ── A basket (MESITA-3841): several purchase rows on one PaymentIntent ─────

const F1 = "00000000-0000-4000-8000-0000000d3841";
const F2 = "00000000-0000-4000-8000-0000000e3841";

/** The lead (Small, MX$200) and two followers (Small, then Big, MX$1,000):
 *  MX$1,400 on pi_b. */
function basketTable(op: FakeOp): FakeResult {
  if (op.table === "wallet_purchases" && op.kind === "select") {
    const base = { status: "paid", consumer_id: "c", place_id: PLACE, bonus_cents: 0, stripe_account_id: ACCT, stripe_checkout_session_id: null, stripe_payment_intent_id: "pi_b", created_at: "2026-11-14T00:00:00Z" };
    const lead = { ...base, id: PURCHASE, voucher: "voucher_200", amount_cents: 20000, basket_lead_id: null };
    const followers = [
      { ...base, id: F1, voucher: "voucher_200", amount_cents: 20000, basket_lead_id: PURCHASE },
      { ...base, id: F2, voucher: "voucher_1000", amount_cents: 100000, basket_lead_id: PURCHASE },
    ];
    if (op.filters.basket_lead_id === PURCHASE) return { data: followers };
    if (op.single) return { data: lead };
    return { data: [lead, ...followers] };
  }
  return accountTable(true)(op);
}

Deno.test("basket pi: succeeded credits the lead and every follower with the same PaymentIntent", async () => {
  const fake = fakeAdmin({ table: basketTable, rpc: () => ({ data: { ok: true, outcome: "credited" } }) });
  const r = await handleConnectEvent(
    { admin: fake.client, stripe: noStripe, livemode: false },
    event("payment_intent.succeeded", { id: "pi_b", metadata: { mesita_kind: "wallet_voucher", purchase_id: PURCHASE, voucher: "voucher_200", basket: "3" } }),
  );
  assertEquals(r.body, { ok: true, purchase_id: PURCHASE, outcome: "credited", basket: 3 });
  const paid = new Date(1_800_000_000 * 1000).toISOString();
  const hour = new Date((1_800_000_000 + 10800) * 1000).toISOString();
  assertEquals(fake.rpcs.filter((x) => x.name === "wallet_credit_purchase").map((x) => x.args), [PURCHASE, F1, F2].map((id) => ({ p_purchase_id: id, p_payment_intent: "pi_b", p_available_at: paid, p_bonus_available_at: hour })));
});

// MESITA-5134: the Credits Limit again at settlement. A voucher that settles
// over the limit is kept (the guest paid) and logged; nothing is reversed.
Deno.test("voucher pi: a settlement over the Credits Limit is kept and logged, never refused", async () => {
  const errors: string[] = [];
  const original = console.error;
  console.error = (...a: unknown[]) => void errors.push(a.map(String).join(" "));
  try {
    const fake = fakeAdmin({
      table: purchaseRow(null),
      rpc: (name) => {
        if (name === "place_standard_outstanding") return { data: 5_100_000 };
        if (name === "place_credit_limit_info") return { data: { limit_cents: 5_000_000, fee_bps: 500 } };
        return { data: { ok: true, outcome: "credited" } };
      },
    });
    const e = event("payment_intent.succeeded", { id: "pi_v", metadata: { mesita_kind: "wallet_voucher", purchase_id: PURCHASE, voucher: "voucher_5000" } });
    const r = await handleConnectEvent({ admin: fake.client, stripe: noStripe, livemode: false }, e);
    assertEquals(r.body, { ok: true, purchase_id: PURCHASE, outcome: "credited" });
    assertEquals(fake.rpcs.map((x) => x.name).sort(), ["place_credit_limit_info", "place_standard_outstanding", "wallet_credit_purchase"]);
    assertEquals(errors.some((l) => l.includes("settled_over_limit")), true);
    assertEquals(fake.ops.filter((o) => o.table === "wallet_purchases" && o.kind === "update").length, 0);
  } finally {
    console.error = original;
  }
});

Deno.test("basket pi: canceled releases the lead and every follower", async () => {
  const fake = fakeAdmin({ table: basketTable });
  const r = await handleConnectEvent(
    { admin: fake.client, stripe: noStripe, livemode: false },
    event("payment_intent.canceled", { id: "pi_b", metadata: { mesita_kind: "wallet_voucher", purchase_id: PURCHASE } }),
  );
  assertEquals(r.body.outcome, "released");
  const released = fake.ops.filter((o) => o.table === "wallet_purchases" && o.kind === "update").map((o) => o.filters.id);
  assertEquals(released, [PURCHASE, F1, F2]);
  assertEquals(fake.rpcs, []);
});

Deno.test("basket refund: a full refund spreads Stripe's amount over every row, each its whole amount", async () => {
  const fake = fakeAdmin({ table: basketTable, rpc: refundOk });
  const r = await handleConnectEvent({ admin: fake.client, stripe: noStripe, livemode: false }, event("charge.refunded", { id: "ch_b", payment_intent: "pi_b", amount: 140000, amount_refunded: 140000 }));
  assertEquals(r.body.basket, 3);
  assertEquals(fake.rpcs.map((x) => x.args), [
    { p_purchase_id: PURCHASE, p_amount_refunded: 20000 },
    { p_purchase_id: F1, p_amount_refunded: 20000 },
    { p_purchase_id: F2, p_amount_refunded: 100000 },
  ]);
});

Deno.test("basket refund: a partial refund fills the rows in order; a lost dispute spreads the same way", async () => {
  const fake = fakeAdmin({ table: basketTable, rpc: refundOk });
  await handleConnectEvent({ admin: fake.client, stripe: noStripe, livemode: false }, event("charge.refunded", { id: "ch_b", payment_intent: "pi_b", amount: 140000, amount_refunded: 30000 }));
  assertEquals(fake.rpcs.map((x) => x.args), [
    { p_purchase_id: PURCHASE, p_amount_refunded: 20000 },
    { p_purchase_id: F1, p_amount_refunded: 10000 },
  ]);

  const lost = fakeAdmin({ table: basketTable, rpc: refundOk });
  const stripe = disputeStripe({ id: "ch_b", amount: 140000, amount_refunded: 30000, payment_intent: "pi_b" });
  await handleConnectEvent({ admin: lost.client, stripe, livemode: false }, event("charge.dispute.closed", dispute("lost", { charge: "ch_b", payment_intent: "pi_b", amount: 110000 })));
  assertEquals(lost.rpcs.map((x) => x.args), [
    { p_purchase_id: PURCHASE, p_amount_refunded: 20000, p_reason: "dispute_lost" },
    { p_purchase_id: F1, p_amount_refunded: 20000, p_reason: "dispute_lost" },
    { p_purchase_id: F2, p_amount_refunded: 100000, p_reason: "dispute_lost" },
    // MESITA-5578: one hold per dispute, ended once after every row's reversal.
    { p_dispute_id: "dp_1", p_payment_intent: "pi_b", p_outcome: "ended" },
  ]);
});

// ── Quick Checkout (MESITA-8110): its events all run its one settle step,
//    which reads Stripe itself; an event of another purchase changes nothing.

const QUICK_ROW = { id: PURCHASE, place_id: PLACE, paid_by: "quick_checkout", status: "open", voucher: "voucher_200", amount_cents: 20000, currency: "mxn", livemode: false, stripe_account_id: ACCT, stripe_checkout_session_id: "cs_q" };

function quickFake(o: { settle?: FakeResult; byIntent?: unknown[]; row?: Record<string, unknown> } = {}) {
  return fakeAdmin({
    table: (op) => {
      if (op.table === "wallet_purchases" && op.kind === "select") {
        if (op.filters.id === PURCHASE && op.single) return { data: { ...QUICK_ROW, ...o.row } };
        return { data: op.single ? null : (o.byIntent ?? []) };
      }
      return op.kind === "update" ? { data: [{ id: PURCHASE }] } : accountTable(true)(op);
    },
    rpc: (name) => (name === "wallet_quick_settle" ? (o.settle ?? { data: { ok: true, outcome: "already_paid", state: "ready" } }) : holdRpc(name)),
  });
}
const quickStripe = (session: Record<string, unknown>, refunded = 0): StripeCall => (_m, path) =>
  Promise.resolve(
    path.startsWith("checkout/sessions/")
      ? {
        id: "cs_q", metadata: { purchase_id: PURCHASE }, amount_total: 20000, currency: "mxn", livemode: false, status: "complete", payment_status: "paid",
        payment_intent: { id: "pi_q", latest_charge: { id: "ch_q", created: 1_800_000_000, amount: 20000, currency: "mxn", amount_refunded: refunded, disputed: false } },
        ...session,
      }
      : path.startsWith("disputes/") ? { id: "dp_1", status: "won" } : {},
  );

Deno.test("quick: completed settles it once; expired ends it; a database failure is never a 2xx", async () => {
  const done = quickFake();
  const completed = event("checkout.session.completed", { id: "cs_q", metadata: { purchase_id: PURCHASE }, payment_status: "paid" });
  assertEquals(await handleConnectEvent({ admin: done.client, stripe: quickStripe({}), livemode: false }, completed), { status: 200, body: { ok: true, purchase_id: PURCHASE, outcome: "already_paid" } });
  assertEquals(done.rpcs.map((c) => c.name), ["wallet_quick_settle"]);

  const over = quickFake();
  const r = await handleConnectEvent({ admin: over.client, stripe: quickStripe({ status: "expired", payment_status: "unpaid", payment_intent: null }), livemode: false }, event("checkout.session.expired", { id: "cs_q", metadata: { purchase_id: PURCHASE } }));
  assertEquals([r.status, r.body.outcome, over.rpcs], [200, "expired", []]);

  const broken = quickFake({ settle: { error: { message: "boom" } } });
  assertEquals((await handleConnectEvent({ admin: broken.client, stripe: quickStripe({}), livemode: false }, { ...completed, id: "evt_q_broken" })).status, 500);
});

Deno.test("quick: a refund that arrives before the payment's own event is applied, not dropped", async () => {
  const fake = quickFake();
  const r = await handleConnectEvent({ admin: fake.client, stripe: quickStripe({}, 20000), livemode: false }, event("charge.refunded", { id: "ch_q", payment_intent: "pi_q", amount: 20000, amount_refunded: 20000, currency: "mxn", metadata: { purchase_id: PURCHASE } }));
  assertEquals([r.status, r.body.outcome], [200, "already_paid"]);
  assertEquals(fake.rpcs.find((c) => c.name === "wallet_quick_settle")?.args.p_gone_cents, 20000);
});

Deno.test("quick: a payment_intent event never settles it as a saved card's purchase", async () => {
  const fake = quickFake({ row: { stripe_checkout_session_id: null, status: "opening" } });
  const r = await handleConnectEvent({ admin: fake.client, stripe: noStripe, livemode: false }, event("payment_intent.succeeded", { id: "pi_q", metadata: { mesita_kind: "wallet_voucher", purchase_id: PURCHASE } }));
  assertEquals([r.body.ignored, fake.rpcs], ["checkout_owns_it", []]);
});

Deno.test("quick: a late 'dispute opened' for a dispute already won holds nothing", async () => {
  const fake = quickFake({ byIntent: [{ id: PURCHASE, amount_cents: 20000, voucher: "voucher_200", paid_by: "quick_checkout" }] });
  const r = await handleConnectEvent({ admin: fake.client, stripe: quickStripe({}), livemode: false }, event("charge.dispute.created", dispute("needs_response", { payment_intent: "pi_q" })));
  assertEquals([r.status, r.body.dispute_status, fake.rpcs], [200, "won", []]);
});

Deno.test("quick: the place's own Checkout, whose purchase_id is not ours, is acknowledged and never asked of the database", async () => {
  for (const [type, payment_status] of [["completed", "unpaid"], ["completed", "paid"], ["expired", "unpaid"]]) {
    const fake = quickFake();
    const r = await handleConnectEvent({ admin: fake.client, stripe: noStripe, livemode: false }, event(`checkout.session.${type}`, { id: "cs_other", metadata: { purchase_id: "order-17" }, payment_status }));
    assertEquals([r.status, r.body.ignored, fake.rpcs, fake.ops.filter((o) => o.table === "wallet_purchases")], [200, "not_mesita", [], []]);
  }
});
