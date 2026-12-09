// MESITA-6468 — who controls a Premier subscription's renewal, and the
// owner's take-over (money rule, MVP tests). The store is an in-memory twin;
// Stripe answers from its own objects.
//
//   the payer's toggle works before a claim, is refused 403 after it, and
//   comes back when the claim is revoked
//   the owner turns the payer's renewal off; turning it back on is refused
//   while a take-over is scheduled, and always for a guest's card (403
//   not_payer, MESITA-6473); the owner who pays turns their own back on
//   take-over: the payer's renewal off first, a pending_scheduled row, a
//   Checkout whose subscription starts billing at the payer's period end
//   no take-over for a payer who owns the place, nor under 48 hours
//   (Owner Pro → Max on a payer-paid subscription is refused 403 owner_only:
//   subscription-checkout.test.ts, "Pro → Max: only the owner who pays".)

import { assert, assertEquals } from "jsr:@std/assert@1";
import type { ManagerRow } from "../business/place-access.ts";
import type { StripeCall } from "../integrations/stripe/stripe.ts";
import type { RenewalStore, StripeState, SubscriptionRow } from "./premier-subscriptions.ts";
import { handleRenewal, type RenewalDeps, TAKE_OVER_MIN_MS } from "./renewal-control.ts";

const NOW_MS = 1_800_000_000_000;
const PLACE = "00000000-0000-4000-8000-0000000a6468";
const PAYER = "00000000-0000-4000-8000-0000000b6468";
const OWNER = "00000000-0000-4000-8000-0000000c6468";
const RES = "00000000-0000-4000-8000-0000000d6468";
const DAY = 86_400_000;
const PERIOD_END = new Date(NOW_MS + 200 * DAY).toISOString();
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
  const subs = new Map<string, Obj>([["sub_payer", { id: "sub_payer", status: "active", cancel_at_period_end: false, metadata: {} }]]);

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
    if (method === "POST" && path === "checkout/sessions") {
      posted.push(p);
      return { id: "cs_take_over", url: "https://checkout.stripe.com/c/pay/cs_take_over", status: "open" };
    }
    throw new Error(`unexpected Stripe call ${method} ${path}`);
  };

  const store: RenewalStore = {
    sync(rowId, s: StripeState) {
      const r = rows.get(rowId)!;
      r.cancel_at_period_end = s.cancel_at_period_end;
      return Promise.resolve({ outcome: "synced", from: r.status, to: r.status });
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
  return { deps, rows, seats, calls, posted, subs };
}

async function press(w: ReturnType<typeof world>, userId: string, body: Obj) {
  const res = await handleRenewal(w.deps, { id: userId, email: null }, { place_id: PLACE, ...body }, "test");
  return { status: res.status, body: await res.json() as Obj };
}

Deno.test("the payer's toggle: theirs before a claim, refused 403 after it, back when the claim is revoked", async () => {
  const before = world();
  const off = await press(before, PAYER, { action: "renewal_off" });
  assertEquals([off.status, off.body.renews], [200, false]);
  assertEquals(before.subs.get("sub_payer")!.cancel_at_period_end, true, "Stripe first");
  assertEquals(before.rows.get(RES)!.cancel_at_period_end, true, "then the row");

  const claimed = world({ seats: [seat(OWNER)] });
  for (const action of ["renewal_off", "renewal_on"]) {
    const r = await press(claimed, PAYER, { action });
    assertEquals([r.status, r.body.code], [403, "place_managed_by_owner"]);
  }
  assertEquals(claimed.calls, [], "nothing reaches Stripe");
  assertEquals(claimed.rows.get(RES)!.cancel_at_period_end, false);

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

Deno.test("take-over: the payer's renewal off first, a pending_scheduled row, billing from the payer's period end", async () => {
  const w = world({ seats: [seat(OWNER)] });
  const r = await press(w, OWNER, { action: "take_over", tier: 2, return_url: RETURN });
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
  assertEquals((sent.metadata as Obj).tier, "2");

  const pending = [...w.rows.values()].find((x) => x.status === "pending_scheduled")!;
  assert(pending, "the take-over is stored pending_scheduled");
  assertEquals([pending.payer_id, pending.tier, pending.stripe_checkout_session_id], [OWNER, 2, "cs_take_over"]);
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
