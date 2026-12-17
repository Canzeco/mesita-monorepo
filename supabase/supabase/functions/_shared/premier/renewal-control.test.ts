// MESITA-6468 — who controls a Premier subscription's renewal, and the
// owner's take-over (money rule, MVP tests). The store is an in-memory twin;
// Stripe answers from its own objects.
//
//   the payer's toggle works before a claim; after it renewal_on is refused
//   403 and renewal_off still works (MESITA-6482: the cardholder can always
//   stop their card); both come back when the claim is revoked
//   MESITA-6482: the payer of a scheduled or pending take-over cancels it
//   with renewal_off before it bills; the daily sweep cancels a scheduled
//   take-over whose payer no longer owns the place
//   the owner turns the payer's renewal off; turning it back on is refused
//   while a take-over is scheduled, and always for a guest's card (403
//   not_payer, MESITA-6473); the owner who pays turns their own back on
//   MESITA-6488: Stripe is read before a take-over is cancelled; one
//   Stripe already billed is never deleted (Turn off turns its renewal off,
//   the sweep skips it)
//   MESITA-6491: a take-over whose first charge failed and never paid is
//   cancelled now by Turn off (scheduled or already synced past_due), so no
//   retry charges the card; a past_due subscription that paid keeps renewal off
//   MESITA-6495: Stripe's cancel stops collection of every invoice of the
//   customer; after each Premier cancel the same customer's other live
//   subscriptions' open invoices are collected again
//   take-over: the payer's renewal off first, a pending_scheduled row, a
//   Checkout whose subscription starts billing at the payer's period end
//   no take-over for a payer who owns the place, nor under 48 hours
//   (Owner Pro → Max on a payer-paid subscription is refused 403 owner_only:
//   subscription-checkout.test.ts, "Pro → Max: only the owner who pays".)

import { assert, assertEquals } from "jsr:@std/assert@1";
import type { ManagerRow } from "../business/place-access.ts";
import type { StripeCall } from "../integrations/stripe/stripe.ts";
import type { RenewalStore, StripeState, SubscriptionRow } from "./premier-subscriptions.ts";
import { handleRenewal } from "./renewal-control.ts";
import type { RenewalDeps } from "./renewal-core.ts";
import { sweepTakeOvers } from "./take-over-cancel.ts";
import { TAKE_OVER_MIN_MS } from "./take-over-start.ts";
import { StripeError } from "../integrations/stripe/stripe.ts";

const NOW_MS = 1_800_000_000_000;
const PLACE = "00000000-0000-4000-8000-0000000a6468";
const PAYER = "00000000-0000-4000-8000-0000000b6468";
const OWNER = "00000000-0000-4000-8000-0000000c6468";
const RES = "00000000-0000-4000-8000-0000000d6468";
const DAY = 86_400_000;
const PERIOD_END = new Date(NOW_MS + 200 * DAY).toISOString();
const TRIAL_END = Math.floor(Date.parse(PERIOD_END) / 1000);
const RETURN = "https://business.mesita.ai/places/" + PLACE + "/premier";

type Obj = Record<string, unknown>;

function paidRow(over: Partial<SubscriptionRow> = {}): SubscriptionRow {
  return {
    id: RES,
    place_id: PLACE,
    payer_id: PAYER,
    tier: 1,
    status: "active",
    stripe_subscription_id: "sub_payer",
    stripe_checkout_session_id: "cs_payer",
    flow_id: null,
    expires_at: null,
    current_period_end: PERIOD_END,
    cancel_at_period_end: false,
    livemode: false,
    created_at: new Date(NOW_MS - 100 * DAY).toISOString(),
    ...over,
  };
}

function seat(consumer: string, over: Partial<ManagerRow> = {}): ManagerRow {
  return {
    id: crypto.randomUUID(),
    place_id: PLACE,
    consumer_id: consumer,
    method: "phone_code",
    role: "owner",
    verified_at: new Date(NOW_MS - DAY).toISOString(),
    expires_at: "infinity",
    revoked_at: null,
    ...over,
  } as ManagerRow;
}

function world(o: { rows?: SubscriptionRow[]; seats?: ManagerRow[]; flag?: boolean; stripe?: boolean } = {}) {
  const rows = new Map<string, SubscriptionRow>((o.rows ?? [paidRow()]).map((r) => [r.id, { ...r }]));
  const seats = o.seats ?? [];
  const calls: string[] = [];
  const posted: Obj[] = [];
  const subs = new Map<string, Obj>([
    ["sub_payer", { id: "sub_payer", status: "active", cancel_at_period_end: false, metadata: {} }],
    ["sub_owner", { id: "sub_owner", status: "trialing", trial_end: TRIAL_END, cancel_at_period_end: false, metadata: {} }],
  ]);
  const sessions = new Map<string, Obj>();
  // Paid invoices by subscription (MESITA-6491); none listed: none paid.
  const invoices = new Map<string, Obj[]>();
  const deleted: Obj[] = [];
  // The customer's open invoices across subscriptions (MESITA-6495).
  const customerInvoices: Obj[] = [];
  let failResume = false;

  const stripe: StripeCall = async (method, path, params) => {
    await Promise.resolve();
    calls.push(`${method} ${path}`);
    const p = (params ?? {}) as Obj;
    let m: RegExpMatchArray | null;
    if (method === "POST" && (m = path.match(/^subscriptions\/(.+)$/))) {
      const s = subs.get(decodeURIComponent(m[1]))!;
      s.cancel_at_period_end = p.cancel_at_period_end;
      if (p.metadata) s.metadata = { ...(s.metadata as Obj), ...(p.metadata as Obj) };
      return structuredClone(s);
    }
    if (method === "DELETE" && (m = path.match(/^subscriptions\/(.+)$/))) {
      const s = subs.get(decodeURIComponent(m[1]))!;
      deleted.push(p);
      if (s.status === "canceled") throw new StripeError(path, "invalid_request_error", "resource_missing", 404, "No such subscription");
      s.status = "canceled";
      // Stripe: a cancel stops automatic collection of every finalized
      // invoice of the customer, not just this subscription's.
      for (const inv of customerInvoices) if (s.customer && inv.customer === s.customer && inv.status === "open") inv.auto_advance = false;
      return structuredClone(s);
    }
    if (method === "GET" && path === "invoices" && p.customer) {
      if (failResume) throw new StripeError(path, "api_error", "", 500, "down");
      return { data: customerInvoices.filter((i) => i.customer === p.customer && i.status === p.status).map((i) => structuredClone(i)), has_more: false };
    }
    if (method === "GET" && path === "subscriptions") {
      return { data: [...subs.values()].filter((x) => x.customer === p.customer).map((x) => structuredClone(x)), has_more: false };
    }
    if (method === "POST" && (m = path.match(/^invoices\/(.+)$/))) {
      const inv = customerInvoices.find((i) => i.id === decodeURIComponent(m![1]))!;
      inv.auto_advance = p.auto_advance;
      return structuredClone(inv);
    }
    if (method === "GET" && path === "invoices") {
      return { data: (invoices.get(String(p.subscription)) ?? []).filter((i) => i.status === p.status), has_more: false };
    }
    if (method === "GET" && (m = path.match(/^subscriptions\/(.+)$/))) return structuredClone(subs.get(decodeURIComponent(m[1]))!);
    if (method === "GET" && (m = path.match(/^checkout\/sessions\/([^/]+)$/))) return structuredClone(sessions.get(decodeURIComponent(m[1]))!);
    if (method === "POST" && (m = path.match(/^checkout\/sessions\/([^/]+)\/expire$/))) {
      const cs = sessions.get(decodeURIComponent(m[1]))!;
      cs.status = "expired";
      return structuredClone(cs);
    }
    if (method === "POST" && path === "checkout/sessions") {
      posted.push(p);
      return { id: "cs_take_over", url: "https://checkout.stripe.com/c/pay/cs_take_over", status: "open" };
    }
    throw new Error(`unexpected Stripe call ${method} ${path}`);
  };

  const store: RenewalStore = {
    sync(rowId, s: StripeState) {
      const r = rows.get(rowId)!;
      const from = r.status;
      r.cancel_at_period_end = s.cancel_at_period_end;
      if (s.status !== "keep") r.status = s.status;
      return Promise.resolve({ outcome: "synced", from, to: r.status });
    },
    expire(rowId) {
      const r = rows.get(rowId);
      if (!r || r.status !== "pending_scheduled") return Promise.resolve(false);
      rows.delete(rowId);
      return Promise.resolve(true);
    },
    placeRows(placeId) {
      return Promise.resolve([...rows.values()].filter((r) => r.place_id === placeId && ["active", "past_due", "scheduled", "pending_scheduled"].includes(r.status)).map((r) => ({ ...r })));
    },
    insertTakeOver(r) {
      if ([...rows.values()].some((x) => x.place_id === r.placeId && x.status === "pending_scheduled")) return Promise.resolve({ ok: false, conflict: true });
      const row = paidRow({
        id: crypto.randomUUID(),
        payer_id: r.payerId,
        tier: r.tier,
        status: "pending_scheduled",
        stripe_subscription_id: null,
        stripe_checkout_session_id: null,
        flow_id: r.flowId,
        expires_at: r.expiresAt,
        current_period_end: null,
        created_at: new Date(NOW_MS).toISOString(),
      });
      rows.set(row.id, row);
      return Promise.resolve({ ok: true, row: { ...row } });
    },
    setTakeOverSession(id, sessionId) {
      const r = rows.get(id);
      if (!r || r.status !== "pending_scheduled") return Promise.resolve(false);
      r.stripe_checkout_session_id = sessionId;
      return Promise.resolve(true);
    },
  };

  const deps: RenewalDeps = {
    store,
    stripe: o.stripe === false ? null : stripe,
    livemode: false,
    now: () => NOW_MS,
    flagOn: () => Promise.resolve(o.flag ?? true),
    place: () => Promise.resolve({ result: "ok", level: 1, name: "Café", already: true, until: PERIOD_END }),
    seats: () => Promise.resolve(seats),
    prices: () => Promise.resolve({ 1: 10000, 2: 100000 }),
    catalog: () => Promise.resolve({ ok: false, stale: null } as never),
    customer: (userId) => Promise.resolve(`cus_${userId.slice(-4)}`),
    missingKeyVar: () => "STRIPE_SECRET_KEY",
  };
  const resumeFails = () => {
    failResume = true;
  };
  return { deps, rows, seats, calls, posted, subs, sessions, invoices, deleted, customerInvoices, resumeFails };
}

async function press(w: ReturnType<typeof world>, userId: string, body: Obj) {
  const res = await handleRenewal(w.deps, { id: userId, email: null }, { place_id: PLACE, ...body }, "test");
  return { status: res.status, body: await res.json() as Obj };
}

Deno.test("the payer's toggle: theirs before a claim, renewal_on refused 403 after it, back when the claim is revoked", async () => {
  const before = world();
  const off = await press(before, PAYER, { action: "renewal_off" });
  assertEquals([off.status, off.body.renews], [200, false]);
  assertEquals(before.subs.get("sub_payer")!.cancel_at_period_end, true, "Stripe first");
  assertEquals(before.rows.get(RES)!.cancel_at_period_end, true, "then the row");

  const claimed = world({ seats: [seat(OWNER)], rows: [paidRow({ cancel_at_period_end: true })] });
  const on = await press(claimed, PAYER, { action: "renewal_on" });
  assertEquals([on.status, on.body.code], [403, "place_managed_by_owner"]);
  assertEquals(claimed.calls, [], "nothing reaches Stripe");
  assertEquals(claimed.rows.get(RES)!.cancel_at_period_end, true);

  const revoked = world({ seats: [seat(OWNER, { revoked_at: new Date(NOW_MS - 1000).toISOString() })] });
  const back = await press(revoked, PAYER, { action: "renewal_off" });
  assertEquals(back.status, 200);

  // Anyone else on an unclaimed place.
  const stranger = await press(world(), OWNER, { action: "renewal_off" });
  assertEquals([stranger.status, stranger.body.code], [403, "payer_only"]);
});

Deno.test("the owner turns the payer's renewal off; back on is refused while a take-over is scheduled", async () => {
  const w = world({ seats: [seat(OWNER)] });
  const off = await press(w, OWNER, { action: "renewal_off" });
  assertEquals([off.status, off.body.renews], [200, false]);
  assertEquals(w.subs.get("sub_payer")!.cancel_at_period_end, true);

  const scheduled = paidRow({ id: crypto.randomUUID(), payer_id: OWNER, status: "scheduled", stripe_subscription_id: "sub_owner", cancel_at_period_end: false });
  const w2 = world({ seats: [seat(OWNER)], rows: [paidRow({ cancel_at_period_end: true }), scheduled] });
  const on = await press(w2, OWNER, { action: "renewal_on" });
  assertEquals([on.status, on.body.code], [409, "take_over_scheduled"]);
  assertEquals(w2.calls, []);
});

Deno.test("the owner never turns a guest's card back on (403 not_payer); their own card, yes", async () => {
  const w = world({ seats: [seat(OWNER)], rows: [paidRow({ cancel_at_period_end: true })] });
  w.subs.get("sub_payer")!.cancel_at_period_end = true;
  const on = await press(w, OWNER, { action: "renewal_on" });
  assertEquals([on.status, on.body.code], [403, "not_payer"]);
  assertEquals(w.calls, [], "nothing reaches Stripe");
  assertEquals(w.rows.get(RES)!.cancel_at_period_end, true);
  assertEquals(w.subs.get("sub_payer")!.cancel_at_period_end, true);

  const own = world({ seats: [seat(OWNER)], rows: [paidRow({ payer_id: OWNER, cancel_at_period_end: true })] });
  const mine = await press(own, OWNER, { action: "renewal_on" });
  assertEquals([mine.status, mine.body.renews], [200, true]);
  assertEquals(own.rows.get(RES)!.cancel_at_period_end, false);

  // A payer on an unclaimed place turns their own back on.
  const unclaimed = world({ rows: [paidRow({ cancel_at_period_end: true })] });
  assertEquals((await press(unclaimed, PAYER, { action: "renewal_on" })).status, 200);
});

Deno.test("take-over: the retired Max (tier 2) answers tier_retired and asks Stripe nothing", async () => {
  const w = world({ seats: [seat(OWNER)] });
  const r = await press(w, OWNER, { action: "take_over", tier: 2, return_url: RETURN });
  assertEquals([r.status, r.body.code], [400, "tier_retired"]);
  assertEquals(w.calls, []);
});

Deno.test("take-over: the payer's renewal off first, a pending_scheduled row, billing from the payer's period end", async () => {
  const w = world({ seats: [seat(OWNER)] });
  const r = await press(w, OWNER, { action: "take_over", tier: 1, return_url: RETURN });
  assertEquals(r.status, 200);
  assertEquals(r.body.starts_at, PERIOD_END);
  assertEquals(w.calls, ["POST subscriptions/sub_payer", "POST checkout/sessions"]);
  assertEquals(w.rows.get(RES)!.cancel_at_period_end, true);
  assertEquals(w.rows.get(RES)!.status, "active", "no refund, no mid-period cancel");

  const sent = w.posted[0];
  const subData = sent.subscription_data as Obj;
  assertEquals(sent.mode, "subscription");
  assertEquals(subData.trial_end, Math.floor(Date.parse(PERIOD_END) / 1000));
  assertEquals((subData.metadata as Obj).take_over_of, RES);
  assertEquals((sent.metadata as Obj).take_over_of, RES);
  assertEquals((sent.metadata as Obj).payer_id, OWNER);
  assertEquals((sent.metadata as Obj).tier, "1");

  const pending = [...w.rows.values()].find((x) => x.status === "pending_scheduled")!;
  assert(pending, "the take-over is stored pending_scheduled");
  assertEquals([pending.payer_id, pending.tier, pending.stripe_checkout_session_id], [OWNER, 1, "cs_take_over"]);
});

Deno.test("no take-over for a payer who owns the place, under 48 hours, for a non-owner, or with the flag off", async () => {
  const mine = world({ seats: [seat(PAYER)] });
  const r1 = await press(mine, PAYER, { action: "take_over", tier: 1, return_url: RETURN });
  assertEquals([r1.status, r1.body.code], [409, "take_over_not_needed"]);
  assertEquals(mine.calls, []);
  // The payer who became the owner keeps the toggle.
  assertEquals((await press(mine, PAYER, { action: "renewal_off" })).status, 200);

  const late = world({ seats: [seat(OWNER)], rows: [paidRow({ current_period_end: new Date(NOW_MS + TAKE_OVER_MIN_MS - 60_000).toISOString() })] });
  const r2 = await press(late, OWNER, { action: "take_over", tier: 1, return_url: RETURN });
  assertEquals([r2.status, r2.body.code], [409, "take_over_too_late"]);
  assertEquals(late.calls, []);
  assertEquals(late.rows.get(RES)!.cancel_at_period_end, false);

  const payer = await press(world({ seats: [seat(OWNER)] }), PAYER, { action: "take_over", tier: 1, return_url: RETURN });
  assertEquals([payer.status, payer.body.code], [403, "place_managed_by_owner"]);

  const off = world({ seats: [seat(OWNER)], flag: false });
  const r3 = await press(off, OWNER, { action: "renewal_off" });
  assertEquals([r3.status, r3.body.code], [404, "not_available"]);
  assertEquals(off.calls, []);
});

// ── MESITA-6482: whoever's card pays can always stop its renewal ──────────

Deno.test("MESITA-6482 case 2: a guest payer turns their own renewal off after an owner claims the place", async () => {
  const w = world({ seats: [seat(OWNER)] });
  const off = await press(w, PAYER, { action: "renewal_off" });
  assertEquals([off.status, off.body.renews], [200, false]);
  assertEquals(w.calls, ["POST subscriptions/sub_payer"], "Stripe first");
  assertEquals(w.subs.get("sub_payer")!.cancel_at_period_end, true);
  assertEquals(w.rows.get(RES)!.cancel_at_period_end, true, "then the row");

  // Back on stays the owner's rule: refused, nothing sent.
  const on = await press(w, PAYER, { action: "renewal_on" });
  assertEquals([on.status, on.body.code], [403, "place_managed_by_owner"]);
  assertEquals(w.calls.length, 1);

  // Someone who does not pay still cannot turn it off on a claimed place.
  const stranger = await press(world({ seats: [seat(OWNER)] }), "00000000-0000-4000-8000-0000000e6482", { action: "renewal_off" });
  assertEquals([stranger.status, stranger.body.code], [403, "place_managed_by_owner"]);
});

Deno.test("MESITA-6482 case 1: the owner cancels their scheduled take-over before it bills; the guest's row is untouched", async () => {
  const TO = "00000000-0000-4000-8000-0000000f6482";
  const scheduled = paidRow({ id: TO, payer_id: OWNER, tier: 2, status: "scheduled", stripe_subscription_id: "sub_owner", stripe_checkout_session_id: "cs_owner" });
  const w = world({ seats: [seat(OWNER)], rows: [paidRow({ cancel_at_period_end: true }), scheduled] });
  w.subs.get("sub_payer")!.cancel_at_period_end = true;

  const off = await press(w, OWNER, { action: "renewal_off" });
  assertEquals(off.status, 200);
  assertEquals([off.body.renews, off.body.status, off.body.subscription_id, off.body.take_over], [false, "canceled", TO, true], "the answer reports the take-over");
  assertEquals(w.calls, ["GET subscriptions/sub_owner", "DELETE subscriptions/sub_owner"], "Stripe read first, then cancelled, nothing else");
  assertEquals(w.subs.get("sub_owner")!.status, "canceled");
  assertEquals(w.rows.get(TO)!.status, "canceled", "the row from Stripe's answer");
  assertEquals([w.rows.get(RES)!.status, w.rows.get(RES)!.cancel_at_period_end], ["active", true], "the guest's year runs on, never re-armed");

  // A second press finds no take-over: the guest's row is the owner's to
  // turn off (already off) and nothing is cancelled twice.
  const again = await press(w, OWNER, { action: "renewal_off" });
  assertEquals(again.status, 200);
  assertEquals(w.calls.filter((c) => c.startsWith("DELETE")).length, 1, "cancelled once");
  assertEquals(w.subs.get("sub_payer")!.cancel_at_period_end, true, "the guest's renewal stays off");

  // Already cancelled at Stripe (a retry after a lost answer): read back, synced.
  const w2 = world({ seats: [seat(OWNER)], rows: [paidRow({ cancel_at_period_end: true }), { ...scheduled }] });
  w2.subs.get("sub_owner")!.status = "canceled";
  const retry = await press(w2, OWNER, { action: "renewal_off" });
  assertEquals([retry.status, retry.body.status], [200, "canceled"]);
  assertEquals(w2.rows.get(TO)!.status, "canceled");
});

Deno.test("MESITA-6482 case 1: a pending take-over's open Checkout is expired and its row deleted; a paid one waits", async () => {
  const TO = "00000000-0000-4000-8000-0000001f6482";
  const pending = paidRow({
    id: TO,
    payer_id: OWNER,
    status: "pending_scheduled",
    stripe_subscription_id: null,
    stripe_checkout_session_id: "cs_pending",
    current_period_end: null,
  });
  const w = world({ seats: [seat(OWNER)], rows: [paidRow({ cancel_at_period_end: true }), pending] });
  w.sessions.set("cs_pending", { id: "cs_pending", status: "open" });
  const off = await press(w, OWNER, { action: "renewal_off" });
  assertEquals([off.status, off.body.status, off.body.subscription_id], [200, "canceled", TO]);
  assertEquals(w.calls, ["GET checkout/sessions/cs_pending", "POST checkout/sessions/cs_pending/expire"]);
  assertEquals(w.rows.has(TO), false, "the reservation is gone");

  const paid = world({ seats: [seat(OWNER)], rows: [paidRow({ cancel_at_period_end: true }), { ...pending }] });
  paid.sessions.set("cs_pending", { id: "cs_pending", status: "complete" });
  const wait = await press(paid, OWNER, { action: "renewal_off" });
  assertEquals([wait.status, wait.body.code], [409, "in_progress"]);
  assertEquals(paid.rows.get(TO)!.status, "pending_scheduled", "the webhook lands it; the next press cancels it");
});

Deno.test("MESITA-6482 case 1: the sweep cancels a scheduled take-over whose payer lost the owner seat, and keeps the owner's", async () => {
  const LOST = "00000000-0000-4000-8000-0000002f6482";
  const KEPT = "00000000-0000-4000-8000-0000003f6482";
  const OTHER_PLACE = "00000000-0000-4000-8000-0000004f6482";
  const lost = paidRow({ id: LOST, payer_id: OWNER, status: "scheduled", stripe_subscription_id: "sub_owner" });
  const kept = paidRow({ id: KEPT, place_id: OTHER_PLACE, payer_id: OWNER, status: "scheduled", stripe_subscription_id: "sub_kept" });
  const w = world({ rows: [lost, kept] });
  w.subs.set("sub_kept", { id: "sub_kept", status: "trialing", trial_end: TRIAL_END, cancel_at_period_end: false, metadata: {} });
  const seatsByPlace: Record<string, ManagerRow[]> = {
    [PLACE]: [seat(OWNER, { revoked_at: new Date(NOW_MS - 1000).toISOString() })],
    [OTHER_PLACE]: [seat(OWNER, { place_id: OTHER_PLACE } as Partial<ManagerRow>)],
  };
  const report = await sweepTakeOvers({
    ...w.deps,
    seats: (placeId) => Promise.resolve(seatsByPlace[placeId] ?? []),
    scheduledRows: () => Promise.resolve([...w.rows.values()].filter((r) => r.status === "scheduled").map((r) => ({ ...r }))),
  });
  assertEquals(report, { checked: 2, canceled: 1, billed: 0, failed: 0 });
  assertEquals(w.calls, ["GET subscriptions/sub_owner", "DELETE subscriptions/sub_owner"]);
  assertEquals(w.rows.get(LOST)!.status, "canceled");
  assertEquals(w.rows.get(KEPT)!.status, "scheduled", "the owner still owns it: it bills as planned");
});

Deno.test("MESITA-6481: the payer's toggle writes the renewal the webhook reads after Pro → Max, so a toggle while an upgrade waits is kept", async () => {
  const w = world();
  w.subs.get("sub_payer")!.metadata = { renewal_before_upgrade: "on" };
  const off = await press(w, PAYER, { action: "renewal_off" });
  assertEquals(off.status, 200);
  assertEquals((w.subs.get("sub_payer")!.metadata as Obj).renewal_before_upgrade, "off", "a stale \"on\" never re-arms a declined Max year");
  const on = await press(w, PAYER, { action: "renewal_on" });
  assertEquals(on.status, 200);
  assertEquals((w.subs.get("sub_payer")!.metadata as Obj).renewal_before_upgrade, "on");
});

// ── MESITA-6488 case 1: a take-over Stripe already billed is never deleted ──

Deno.test("MESITA-6488 case 1: the owner's Turn off on a take-over Stripe already billed turns its renewal off, never deletes the paid year", async () => {
  const TO = "00000000-0000-4000-8000-0000000f6488";
  // The row still says scheduled (the trial-end webhook is late); Stripe has
  // moved the subscription out of its trial and billed it.
  const scheduled = paidRow({ id: TO, payer_id: OWNER, tier: 2, status: "scheduled", stripe_subscription_id: "sub_owner" });
  const w = world({ seats: [seat(OWNER)], rows: [paidRow({ cancel_at_period_end: true }), scheduled] });
  const yearEnd = Math.floor((NOW_MS + 364 * DAY) / 1000);
  Object.assign(w.subs.get("sub_owner")!, { status: "active", trial_end: Math.floor((NOW_MS - DAY) / 1000), current_period_end: yearEnd });

  const off = await press(w, OWNER, { action: "renewal_off" });
  assertEquals(off.status, 200);
  assertEquals([off.body.renews, off.body.status, off.body.billed], [false, "active", true]);
  assertEquals(off.body.current_period_end, new Date(yearEnd * 1000).toISOString(), "the paid year's end, not the trial's");
  assertEquals(w.calls.filter((c) => c.startsWith("DELETE")), [], "a paid year is never deleted");
  assertEquals(w.subs.get("sub_owner")!.status, "active");
  assertEquals(w.subs.get("sub_owner")!.cancel_at_period_end, true, "its renewal is off instead");
  assertEquals((w.subs.get("sub_owner")!.metadata as Obj).renewal_before_upgrade, "off");
  assertEquals([w.rows.get(TO)!.status, w.rows.get(TO)!.cancel_at_period_end], ["active", true], "the row says what Stripe says");

  // A trial whose end has passed (Stripe about to bill): never deleted either.
  const late = world({ seats: [seat(OWNER)], rows: [paidRow({ cancel_at_period_end: true }), { ...scheduled }] });
  late.subs.get("sub_owner")!.trial_end = Math.floor((NOW_MS - 60_000) / 1000);
  assertEquals((await press(late, OWNER, { action: "renewal_off" })).status, 200);
  assertEquals(late.calls.filter((c) => c.startsWith("DELETE")), []);
});

Deno.test("MESITA-6488 case 1: the sweep never deletes a take-over Stripe already billed; it syncs the row and skips it", async () => {
  const BILLED = "00000000-0000-4000-8000-0000001f6488";
  const row = paidRow({ id: BILLED, payer_id: OWNER, status: "scheduled", stripe_subscription_id: "sub_owner" });
  const w = world({ rows: [row] });
  Object.assign(w.subs.get("sub_owner")!, { status: "active", trial_end: Math.floor((NOW_MS - DAY) / 1000) });
  const report = await sweepTakeOvers({
    ...w.deps,
    seats: () => Promise.resolve([seat(OWNER, { revoked_at: new Date(NOW_MS - 1000).toISOString() })]),
    scheduledRows: () => Promise.resolve([...w.rows.values()].filter((r) => r.status === "scheduled").map((r) => ({ ...r }))),
  });
  assertEquals(report, { checked: 1, canceled: 0, billed: 1, failed: 0 });
  assertEquals(w.calls, ["GET subscriptions/sub_owner"], "read only: no DELETE, no renewal change");
  assertEquals(w.subs.get("sub_owner")!.status, "active");
  assertEquals(w.rows.get(BILLED)!.status, "active", "synced from Stripe");
});

// ── MESITA-6491: a first year never paid is cancelled, not left to retry ──

/** A take-over past its trial whose first charge failed: Stripe past_due,
 *  only the $0 trial invoice paid. */
function unpaidTakeOver(w: ReturnType<typeof world>) {
  Object.assign(w.subs.get("sub_owner")!, { status: "past_due", trial_end: Math.floor((NOW_MS - DAY) / 1000) });
  w.invoices.set("sub_owner", [
    { id: "in_trial", status: "paid", amount_paid: 0 },
    { id: "in_first", status: "open", amount_paid: 0 },
  ]);
}

Deno.test("MESITA-6491: Turn off on a scheduled take-over whose first charge failed cancels it now; no retry can charge the card", async () => {
  const TO = "00000000-0000-4000-8000-0000000f6491";
  const scheduled = paidRow({ id: TO, payer_id: OWNER, tier: 2, status: "scheduled", stripe_subscription_id: "sub_owner" });
  const w = world({ seats: [seat(OWNER)], rows: [paidRow({ cancel_at_period_end: true }), scheduled] });
  w.subs.get("sub_payer")!.cancel_at_period_end = true;
  unpaidTakeOver(w);

  const off = await press(w, OWNER, { action: "renewal_off" });
  assertEquals([off.status, off.body.status, off.body.take_over], [200, "canceled", true]);
  assertEquals(w.calls, ["GET subscriptions/sub_owner", "GET invoices", "DELETE subscriptions/sub_owner"]);
  assertEquals(w.deleted, [{ invoice_now: false, prorate: false }], "no final invoice, no proration");
  assertEquals(w.subs.get("sub_owner")!.status, "canceled");
  assertEquals(w.rows.get(TO)!.status, "canceled", "the row from Stripe's answer");
  assertEquals(w.subs.get("sub_payer")!.cancel_at_period_end, true, "the guest's card is never re-armed");
});

Deno.test("MESITA-6491: Turn off on a take-over already synced past_due, never paid, cancels it now", async () => {
  const TO = "00000000-0000-4000-8000-0000001f6491";
  // The payer's row retired when the take-over went past_due.
  const w = world({ seats: [seat(OWNER)], rows: [paidRow({ id: TO, payer_id: OWNER, tier: 2, status: "past_due", stripe_subscription_id: "sub_owner" })] });
  unpaidTakeOver(w);

  const off = await press(w, OWNER, { action: "renewal_off" });
  assertEquals([off.status, off.body.renews, off.body.status], [200, false, "canceled"]);
  assertEquals(w.calls, ["GET subscriptions/sub_owner", "GET invoices", "DELETE subscriptions/sub_owner"]);
  assertEquals(w.deleted, [{ invoice_now: false, prorate: false }]);
  assertEquals(w.rows.get(TO)!.status, "canceled");
});

Deno.test("MESITA-6491: Turn off on a past_due subscription that has paid an invoice only turns its renewal off", async () => {
  const TO = "00000000-0000-4000-8000-0000002f6491";
  const w = world({ seats: [seat(OWNER)], rows: [paidRow({ id: TO, payer_id: OWNER, status: "past_due", stripe_subscription_id: "sub_owner" })] });
  unpaidTakeOver(w);
  w.invoices.get("sub_owner")!.push({ id: "in_year_one", status: "paid", amount_paid: 10000 });

  const off = await press(w, OWNER, { action: "renewal_off" });
  assertEquals([off.status, off.body.renews, off.body.status], [200, false, "past_due"]);
  assertEquals(w.calls, ["GET subscriptions/sub_owner", "GET invoices", "POST subscriptions/sub_owner"]);
  assertEquals(w.deleted, [], "a paid subscription is never deleted");
  assertEquals(w.subs.get("sub_owner")!.cancel_at_period_end, true);
  assertEquals([w.rows.get(TO)!.status, w.rows.get(TO)!.cancel_at_period_end], ["past_due", true]);

  // A year settled from the customer's credit balance (amount_paid 0, total
  // above 0) is a paid year too: never deleted.
  const credit = world({ seats: [seat(OWNER)], rows: [paidRow({ id: TO, payer_id: OWNER, status: "past_due", stripe_subscription_id: "sub_owner" })] });
  unpaidTakeOver(credit);
  credit.invoices.get("sub_owner")!.push({ id: "in_year_one", status: "paid", amount_paid: 0, total: 10000 });
  assertEquals((await press(credit, OWNER, { action: "renewal_off" })).body.status, "past_due");
  assertEquals(credit.deleted, []);
});

Deno.test("MESITA-6491: the sweep cancels a scheduled take-over whose first charge failed and whose payer lost the seat", async () => {
  const LOST = "00000000-0000-4000-8000-0000003f6491";
  const w = world({ rows: [paidRow({ id: LOST, payer_id: OWNER, status: "scheduled", stripe_subscription_id: "sub_owner" })] });
  unpaidTakeOver(w);
  const report = await sweepTakeOvers({
    ...w.deps,
    seats: () => Promise.resolve([seat(OWNER, { revoked_at: new Date(NOW_MS - 1000).toISOString() })]),
    scheduledRows: () => Promise.resolve([...w.rows.values()].filter((r) => r.status === "scheduled").map((r) => ({ ...r }))),
  });
  assertEquals(report, { checked: 1, canceled: 1, billed: 0, failed: 0 });
  assertEquals(w.calls, ["GET subscriptions/sub_owner", "GET invoices", "DELETE subscriptions/sub_owner"]);
  assertEquals(w.deleted, [{ invoice_now: false, prorate: false }]);
  assertEquals(w.rows.get(LOST)!.status, "canceled");
});

// ── MESITA-6495: a cancel never stops another place's collection ──────────

/** The owner (one Stripe customer) also pays place B, whose renewal is
 *  failing: its open invoice is being retried. A second customer's invoice,
 *  an `unpaid` subscription's and the cancelled subscription's own are there
 *  too. */
function otherPlaceFailing(w: ReturnType<typeof world>) {
  const CUS = "cus_owner";
  w.subs.get("sub_owner")!.customer = CUS;
  w.subs.set("sub_b", { id: "sub_b", customer: CUS, status: "past_due", cancel_at_period_end: false, metadata: {} });
  w.subs.set("sub_dead", { id: "sub_dead", customer: CUS, status: "unpaid", cancel_at_period_end: false, metadata: {} });
  const inv = (id: string, sub: string, customer = CUS) => ({
    id,
    customer,
    status: "open",
    auto_advance: true,
    parent: { type: "subscription_details", subscription_details: { subscription: sub } },
  });
  w.customerInvoices.push(inv("in_b", "sub_b"), inv("in_own", "sub_owner"), inv("in_dead", "sub_dead"), inv("in_stranger", "sub_x", "cus_other"));
  // sub_dead's invoice was stopped by Stripe's own unpaid rule, not by us.
  w.customerInvoices.find((i) => i.id === "in_dead")!.auto_advance = false;
  return (id: string) => w.customerInvoices.find((i) => i.id === id)!.auto_advance;
}

Deno.test("MESITA-6495: cancelling a take-over in its trial keeps collecting the same customer's other place's failing renewal", async () => {
  const TO = "00000000-0000-4000-8000-0000000f6495";
  const scheduled = paidRow({ id: TO, payer_id: OWNER, tier: 2, status: "scheduled", stripe_subscription_id: "sub_owner" });
  const w = world({ seats: [seat(OWNER)], rows: [paidRow({ cancel_at_period_end: true }), scheduled] });
  const autoAdvance = otherPlaceFailing(w);

  const off = await press(w, OWNER, { action: "renewal_off" });
  assertEquals([off.status, off.body.status], [200, "canceled"]);
  assertEquals(w.subs.get("sub_owner")!.status, "canceled");
  assertEquals(autoAdvance("in_b"), true, "place B's renewal is retried again");
  assertEquals(autoAdvance("in_own"), false, "the cancelled subscription's own invoice stays stopped");
  assertEquals(autoAdvance("in_dead"), false, "an unpaid subscription is never revived");
  assertEquals(autoAdvance("in_stranger"), true, "another customer is never touched");
  assertEquals(w.calls.filter((c) => c.startsWith("POST invoices/")), ["POST invoices/in_b"], "only B's invoice is written");
});

Deno.test("MESITA-6495: cancelling a never-paid take-over keeps collecting the same customer's other place's failing renewal", async () => {
  const TO = "00000000-0000-4000-8000-0000001f6495";
  const w = world({ seats: [seat(OWNER)], rows: [paidRow({ id: TO, payer_id: OWNER, tier: 2, status: "past_due", stripe_subscription_id: "sub_owner" })] });
  unpaidTakeOver(w);
  const autoAdvance = otherPlaceFailing(w);

  const off = await press(w, OWNER, { action: "renewal_off" });
  assertEquals([off.status, off.body.status, off.body.unpaid_canceled], [200, "canceled", true]);
  assertEquals(autoAdvance("in_b"), true, "place B's renewal is retried again");
  assertEquals(autoAdvance("in_own"), false);
});

Deno.test("MESITA-6495: the sweep's cancel keeps collecting the other place too; a Stripe failure on the resume never undoes the cancel", async () => {
  const LOST = "00000000-0000-4000-8000-0000002f6495";
  const sweep = (w: ReturnType<typeof world>) =>
    sweepTakeOvers({
      ...w.deps,
      seats: () => Promise.resolve([seat(OWNER, { revoked_at: new Date(NOW_MS - 1000).toISOString() })]),
      scheduledRows: () => Promise.resolve([...w.rows.values()].filter((r) => r.status === "scheduled").map((r) => ({ ...r }))),
    });
  const w = world({ rows: [paidRow({ id: LOST, payer_id: OWNER, status: "scheduled", stripe_subscription_id: "sub_owner" })] });
  const autoAdvance = otherPlaceFailing(w);
  assertEquals(await sweep(w), { checked: 1, canceled: 1, billed: 0, failed: 0 });
  assertEquals(autoAdvance("in_b"), true);

  const down = world({ rows: [paidRow({ id: LOST, payer_id: OWNER, status: "scheduled", stripe_subscription_id: "sub_owner" })] });
  otherPlaceFailing(down);
  down.resumeFails();
  assertEquals(await sweep(down), { checked: 1, canceled: 1, billed: 0, failed: 0 }, "the cancel stands and is counted");
  assertEquals(down.rows.get(LOST)!.status, "canceled", "the row is synced from Stripe's answer");
});

Deno.test("MESITA-6495: a second press after a cancel whose answer was lost still gives the other place its collection back", async () => {
  const TO = "00000000-0000-4000-8000-0000003f6495";
  const scheduled = paidRow({ id: TO, payer_id: OWNER, tier: 2, status: "scheduled", stripe_subscription_id: "sub_owner" });
  const w = world({ seats: [seat(OWNER)], rows: [paidRow({ cancel_at_period_end: true }), scheduled] });
  const autoAdvance = otherPlaceFailing(w);
  // The first press cancelled at Stripe (which stopped B's invoice), then
  // failed before the row and the resume were written.
  w.subs.get("sub_owner")!.status = "canceled";
  for (const id of ["in_b", "in_own"]) w.customerInvoices.find((i) => i.id === id)!.auto_advance = false;

  const off = await press(w, OWNER, { action: "renewal_off" });
  assertEquals([off.status, off.body.status], [200, "canceled"]);
  assertEquals(w.rows.get(TO)!.status, "canceled");
  assertEquals(autoAdvance("in_b"), true, "place B's renewal is retried again");
  assertEquals(autoAdvance("in_own"), false);
});
