// MESITA-6473 — the Premier subscription's renewal toggles and Customer Portal
// door (money rule, MVP tests). In-memory rows and a fake Stripe; the row is
// rewritten through applySubscription exactly as the webhook would.
//
//   Business toggle: a non-owner (editor, stranger) → 403 owner_only, no Stripe call
//   the owner turns a guest-paid renewal off, never back on (403 not_payer)
//   Me › Plan toggle: refused once someone else owns the place
//     (403 place_managed_by_owner), allowed before the claim; another guest's row → 404
//   Portal: only the caller's own customer; a body `customer` is never read
//   flag off → 404 not_available everywhere
// Pro → Max refused while past_due is pinned in subscription-checkout.test.ts.

import { assert, assertEquals } from "jsr:@std/assert@1";
import type { StripeCall } from "../integrations/stripe/stripe.ts";
import type { ManagerRow } from "../business/place-access.ts";
import type { StripeState, SubscriptionEventStore, SubscriptionRow, SyncResult } from "./premier-subscriptions.ts";
import { type ManageDeps, ownerView, payerView, type PortalDeps, setRenewal, startPortal } from "./subscription-manage.ts";

const NOW = 1_800_000_000_000;
const PLACE = "00000000-0000-4000-8000-00000000a473";
const PAYER = "00000000-0000-4000-8000-00000000b473";
const OWNER = "00000000-0000-4000-8000-00000000c473";
const EDITOR = "00000000-0000-4000-8000-00000000d473";
const STRANGER = "00000000-0000-4000-8000-00000000e473";
const ROW = "00000000-0000-4000-8000-00000000f473";
const END = new Date(NOW + 200 * 86400_000).toISOString();

function sub(over: Partial<SubscriptionRow> = {}): SubscriptionRow {
  return {
    id: ROW,
    place_id: PLACE,
    payer_id: PAYER,
    tier: 1,
    status: "active",
    stripe_subscription_id: "sub_6473",
    stripe_checkout_session_id: "cs_6473",
    flow_id: null,
    expires_at: null,
    current_period_end: END,
    cancel_at_period_end: false,
    livemode: false,
    created_at: new Date(NOW - 86400_000).toISOString(),
    ...over,
  };
}

function seat(consumerId: string, role: "owner" | "editor" = "owner"): ManagerRow {
  return {
    id: crypto.randomUUID(),
    place_id: PLACE,
    consumer_id: consumerId,
    method: "phone_code",
    role,
    verified_at: new Date(NOW - 86400_000).toISOString(),
    expires_at: "infinity",
    revoked_at: null,
  };
}

type Call = { method: string; path: string; params?: Record<string, unknown> };

function world(opts: { row?: SubscriptionRow | null; seats?: ManagerRow[]; enabled?: boolean; customers?: Record<string, string> }) {
  const rows = new Map<string, SubscriptionRow>();
  if (opts.row) rows.set(opts.row.id, { ...opts.row });
  const calls: Call[] = [];
  const stripe: StripeCall = (method, path, params) => {
    calls.push({ method, path, params });
    if (path.startsWith("subscriptions/")) {
      const r = [...rows.values()].find((x) => path === `subscriptions/${x.stripe_subscription_id}`)!;
      return Promise.resolve({
        id: r.stripe_subscription_id,
        status: r.status,
        cancel_at_period_end: params?.cancel_at_period_end === true,
        metadata: { place_id: r.place_id, payer_id: r.payer_id },
        items: { data: [{ current_period_end: Date.parse(END) / 1000, price: { lookup_key: "premier_pro_cents" } }] },
      });
    }
    if (path === "billing_portal/sessions") return Promise.resolve({ url: `https://billing.stripe.com/p/session/${params?.customer}` });
    return Promise.reject(new Error(`unexpected ${method} ${path}`));
  };
  const subs = {
    byId: (id: string) => Promise.resolve(rows.has(id) ? { ...rows.get(id)! } : null),
    bySubscription: (id: string) => Promise.resolve([...rows.values()].find((r) => r.stripe_subscription_id === id) ?? null),
    sync(rowId: string, s: StripeState): Promise<SyncResult> {
      const v = rows.get(rowId)!;
      v.cancel_at_period_end = s.cancel_at_period_end;
      return Promise.resolve({ outcome: "synced", from: v.status, to: v.status, tier_from: v.tier, tier_to: v.tier, place_id: v.place_id });
    },
  } as unknown as SubscriptionEventStore;
  const deps: ManageDeps = {
    enabled: () => Promise.resolve(opts.enabled ?? true),
    subs,
    liveRowOf: (placeId) => Promise.resolve([...rows.values()].find((r) => r.place_id === placeId && (r.status === "active" || r.status === "past_due")) ?? null),
    seats: () => Promise.resolve(opts.seats ?? []),
    stripe,
    livemode: false,
    nowMs: NOW,
  };
  const portal: PortalDeps = {
    enabled: deps.enabled,
    stripe,
    livemode: false,
    customerOf: (userId) => Promise.resolve(opts.customers?.[userId] ?? null),
  };
  return { rows, calls, deps, portal };
}

async function body(res: Response): Promise<{ status: number; body: Record<string, unknown> }> {
  return { status: res.status, body: await res.json() };
}

Deno.test("Business toggle: only the verified owner; an editor or a stranger is refused before Stripe", async () => {
  for (const who of [EDITOR, STRANGER]) {
    const w = world({ row: sub({ payer_id: OWNER }), seats: [seat(OWNER), seat(EDITOR, "editor")] });
    const r = await body(await setRenewal(w.deps, { userId: who, door: "business" }, { place_id: PLACE, renew: false }));
    assertEquals([r.status, r.body.code], [403, "owner_only"]);
    assertEquals(w.calls.length, 0);
    assertEquals(w.rows.get(ROW)!.cancel_at_period_end, false);
  }
});

Deno.test("Business toggle: the owner who pays turns renewal off and on; Stripe first, then the row", async () => {
  const w = world({ row: sub({ payer_id: OWNER }), seats: [seat(OWNER)] });
  const off = await body(await setRenewal(w.deps, { userId: OWNER, door: "business" }, { place_id: PLACE, renew: false }));
  assertEquals([off.status, off.body.renews, off.body.changed], [200, false, true]);
  assertEquals(w.calls[0].params, { cancel_at_period_end: true });
  assertEquals(w.rows.get(ROW)!.cancel_at_period_end, true);
  const on = await body(await setRenewal(w.deps, { userId: OWNER, door: "business" }, { place_id: PLACE, renew: true }));
  assertEquals([on.status, on.body.renews], [200, true]);
  assertEquals(w.rows.get(ROW)!.cancel_at_period_end, false);
  // The same state again: no Stripe call.
  const again = await body(await setRenewal(w.deps, { userId: OWNER, door: "business" }, { place_id: PLACE, renew: true }));
  assertEquals([again.status, again.body.changed, w.calls.length], [200, false, 2]);
});

Deno.test("Business toggle: a guest's card is turned off by the owner, never back on", async () => {
  const w = world({ row: sub({ payer_id: PAYER }), seats: [seat(OWNER)] });
  const off = await body(await setRenewal(w.deps, { userId: OWNER, door: "business" }, { place_id: PLACE, renew: false }));
  assertEquals([off.status, off.body.renews], [200, false]);
  const on = await body(await setRenewal(w.deps, { userId: OWNER, door: "business" }, { place_id: PLACE, renew: true }));
  assertEquals([on.status, on.body.code], [403, "not_payer"]);
  assertEquals(w.calls.length, 1);
  assertEquals(w.rows.get(ROW)!.cancel_at_period_end, true);
});

Deno.test("Me › Plan toggle: the payer steers before the claim, never after it", async () => {
  const before = world({ row: sub(), seats: [] });
  const ok = await body(await setRenewal(before.deps, { userId: PAYER, door: "consumer" }, { subscription_id: ROW, renew: false }));
  assertEquals([ok.status, ok.body.renews], [200, false]);

  const after = world({ row: sub(), seats: [seat(OWNER)] });
  const r = await body(await setRenewal(after.deps, { userId: PAYER, door: "consumer" }, { subscription_id: ROW, renew: false }));
  assertEquals([r.status, r.body.code], [403, "place_managed_by_owner"]);
  assertEquals(after.calls.length, 0);
  assertEquals(after.rows.get(ROW)!.cancel_at_period_end, false);

  // A payer who is the owner keeps the toggle; a revoked claim hands it back.
  const own = world({ row: sub(), seats: [seat(PAYER)] });
  assertEquals((await setRenewal(own.deps, { userId: PAYER, door: "consumer" }, { subscription_id: ROW, renew: false })).status, 200);
  const revoked = world({ row: sub(), seats: [{ ...seat(OWNER), revoked_at: new Date(NOW - 1000).toISOString() }] });
  assertEquals((await setRenewal(revoked.deps, { userId: PAYER, door: "consumer" }, { subscription_id: ROW, renew: false })).status, 200);
});

Deno.test("Me › Plan toggle: another guest's subscription reads as none", async () => {
  const w = world({ row: sub(), seats: [] });
  const r = await body(await setRenewal(w.deps, { userId: STRANGER, door: "consumer" }, { subscription_id: ROW, renew: false }));
  assertEquals([r.status, r.body.code], [404, "not_found"]);
  assertEquals(w.calls.length, 0);
});

Deno.test("Portal: a session only for the caller's own customer; a body customer is never read", async () => {
  const w = world({ customers: { [OWNER]: "cus_owner", [PAYER]: "cus_payer" } });
  const mine = await body(await startPortal(w.portal, OWNER, { return_url: "https://business.mesita.ai/places/x/premier", customer: "cus_payer" }));
  assertEquals(mine.status, 200);
  assertEquals(w.calls[0].params?.customer, "cus_owner");
  assert(String(mine.body.url).endsWith("cus_owner"));

  const none = await body(await startPortal(w.portal, STRANGER, { return_url: "https://business.mesita.ai/", customer: "cus_payer" }));
  assertEquals([none.status, none.body.code], [404, "no_customer"]);
  assertEquals(w.calls.length, 1);

  const elsewhere = await body(await startPortal(w.portal, OWNER, { return_url: "https://evil.example/" }));
  assertEquals([elsewhere.status, elsewhere.body.code], [400, "return_url_invalid"]);
});

Deno.test("Flag off: every door answers not_available and touches nothing", async () => {
  const w = world({ row: sub({ payer_id: OWNER }), seats: [seat(OWNER)], enabled: false, customers: { [OWNER]: "cus_owner" } });
  const t = await body(await setRenewal(w.deps, { userId: OWNER, door: "business" }, { place_id: PLACE, renew: false }));
  const p = await body(await startPortal(w.portal, OWNER, { return_url: "https://business.mesita.ai/" }));
  assertEquals([t.status, t.body.code, p.status, p.body.code], [404, "not_available", 404, "not_available"]);
  assertEquals(w.calls.length, 0);
});

Deno.test("Views: Upgrade to Max only for the owner who pays a Pro; the payer reads managed by the owner after a claim", () => {
  const prices = { 1: 10_000, 2: 100_000 } as const;
  assertEquals(ownerView(sub({ payer_id: OWNER }), OWNER, [seat(OWNER)], prices, NOW).upgrade, "available");
  assertEquals(ownerView(sub({ payer_id: OWNER, status: "past_due" }), OWNER, [seat(OWNER)], prices, NOW).upgrade, "past_due");
  const guestPaid = ownerView(sub(), OWNER, [seat(OWNER)], prices, NOW);
  assertEquals([guestPaid.payer, guestPaid.upgrade, guestPaid.can_toggle, guestPaid.can_turn_on], ["guest", null, true, false]);
  assertEquals(ownerView(sub(), EDITOR, [seat(OWNER), seat(EDITOR, "editor")], prices, NOW).can_toggle, false);
  assertEquals(payerView(sub(), PAYER, "Casa", [], NOW).managed_by_owner, false);
  const managed = payerView(sub(), PAYER, "Casa", [seat(OWNER)], NOW);
  assertEquals([managed.managed_by_owner, managed.can_toggle], [true, false]);
});
