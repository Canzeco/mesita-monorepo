// MESITA-6473 — the Customer Portal door and the views' toggle rights (money
// rule, MVP tests). A fake Stripe; no database.
//
//   Portal: only the caller's own customer; a body `customer` is never read
//   flag off → 404 not_available, no Stripe call
//   Views: who may press the renewal toggle, by renewal-control.ts's rule
// The toggle itself (consumer-premier-renewal, business-premier-renewal) is
// pinned in renewal-control.test.ts, the owner's not_payer refusal included.
// Pro → Max refused while past_due is pinned in subscription-checkout.test.ts.

import { assert, assertEquals } from "jsr:@std/assert@1";
import type { StripeCall } from "../integrations/stripe/stripe.ts";
import type { ManagerRow } from "../business/place-access.ts";
import type { SubscriptionRow } from "./premier-subscriptions.ts";
import { ownerView, payerView, type PortalDeps, startPortal } from "./subscription-manage.ts";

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

function world(opts: { enabled?: boolean; customers?: Record<string, string> }) {
  const calls: Call[] = [];
  const stripe: StripeCall = (method, path, params) => {
    calls.push({ method, path, params });
    if (path === "billing_portal/sessions") return Promise.resolve({ url: `https://billing.stripe.com/p/session/${params?.customer}` });
    return Promise.reject(new Error(`unexpected ${method} ${path}`));
  };
  const portal: PortalDeps = {
    enabled: () => Promise.resolve(opts.enabled ?? true),
    stripe,
    livemode: false,
    customerOf: (userId) => Promise.resolve(opts.customers?.[userId] ?? null),
  };
  return { calls, portal };
}

async function body(res: Response): Promise<{ status: number; body: Record<string, unknown> }> {
  return { status: res.status, body: await res.json() };
}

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

Deno.test("Flag off: the Portal door answers not_available and touches nothing", async () => {
  const w = world({ enabled: false, customers: { [OWNER]: "cus_owner" } });
  const p = await body(await startPortal(w.portal, OWNER, { return_url: "https://business.mesita.ai/" }));
  assertEquals([p.status, p.body.code], [404, "not_available"]);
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
  assertEquals([managed.managed_by_owner, managed.can_toggle], [true, true], "MESITA-6482: the payer can still turn it off");
});

Deno.test("MESITA-6482 payerView: the cardholder can always turn renewal off, never back on once someone else owns the place", () => {
  // A claimed place: off while it renews; once off, no way back on here.
  const renewing = payerView(sub(), PAYER, "Casa", [seat(OWNER)], NOW);
  assertEquals([renewing.managed_by_owner, renewing.can_toggle], [true, true]);
  const stopped = payerView(sub({ cancel_at_period_end: true }), PAYER, "Casa", [seat(OWNER)], NOW);
  assertEquals([stopped.managed_by_owner, stopped.can_toggle], [true, false]);
  // Unclaimed: both ways, as before.
  assertEquals(payerView(sub({ cancel_at_period_end: true }), PAYER, "Casa", [], NOW).can_toggle, true);
  // The owner's own scheduled take-over: cancellable before it bills.
  const scheduled = payerView(sub({ payer_id: OWNER, status: "scheduled" }), OWNER, "Casa", [seat(OWNER)], NOW);
  assertEquals([scheduled.status, scheduled.managed_by_owner, scheduled.can_toggle], ["scheduled", false, true]);
});
