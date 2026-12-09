// MESITA-6471: the seven-day Premier renewal reminder. The money rule: one
// push per renewal, never twice; and it goes to whoever controls renewal.

import { assertEquals } from "jsr:@std/assert@1";
import type { ManagerRow } from "../business/place-access.ts";
import type { StripeCall } from "../integrations/stripe/stripe.ts";
import type { SubscriptionRow } from "./premier-subscriptions.ts";
import {
  premierRenewalPushEvent,
  type ReminderDeps,
  runRenewalReminders,
  stripeRenewalPrice,
} from "./renewal-reminder.ts";

const NOW = Date.parse("2027-05-25T16:00:00Z");
const PERIOD_END = "2027-06-01T12:00:00.000Z";
const PAYER = "00000000-0000-4000-8000-000000006471";
const OWNER = "00000000-0000-4000-8000-000000006472";
const PLACE = "00000000-0000-4000-8000-000000006473";
const SUB = "00000000-0000-4000-8000-000000006474";

function row(over: Partial<SubscriptionRow> = {}): SubscriptionRow {
  return {
    id: SUB,
    place_id: PLACE,
    payer_id: PAYER,
    tier: 1,
    status: "active",
    stripe_subscription_id: "sub_6471",
    stripe_checkout_session_id: "cs_6471",
    flow_id: null,
    expires_at: null,
    current_period_end: PERIOD_END,
    cancel_at_period_end: false,
    livemode: false,
    created_at: "2026-06-01T12:00:00Z",
    ...over,
  };
}

function stripeSub(over: Record<string, unknown> = {}) {
  return {
    id: "sub_6471",
    status: "active",
    cancel_at_period_end: false,
    metadata: { place_id: PLACE, payer_id: PAYER },
    items: { data: [{ current_period_end: Date.parse(PERIOD_END) / 1000, quantity: 1, price: { unit_amount: 2900, currency: "usd" } }] },
    ...over,
  };
}

function ownerSeat(consumerId: string): ManagerRow {
  return {
    id: "00000000-0000-4000-8000-000000006475",
    place_id: PLACE,
    consumer_id: consumerId,
    method: "phone_code",
    role: "owner",
    verified_at: "2027-01-01T00:00:00Z",
    expires_at: "2099-01-01T00:00:00Z",
    revoked_at: null,
  } as ManagerRow;
}

/** In-memory twin: premier_renewal_remind's unique key is the Set. */
function harness(opts: { rows?: SubscriptionRow[]; seats?: ManagerRow[]; sub?: Record<string, unknown>; flag?: boolean } = {}) {
  const written = new Set<string>();
  const notifications: { id: string; consumerId: string; role: string; amountCents: number; currency: string }[] = [];
  const pushes: { notificationId: string; consumerId: string }[] = [];
  let stripeCalls = 0;
  const stripe: StripeCall = (_method, _path) => {
    stripeCalls++;
    return Promise.resolve(opts.sub ?? stripeSub());
  };
  const deps: ReminderDeps = {
    flagOn: () => Promise.resolve(opts.flag ?? true),
    stripe,
    livemode: false,
    now: () => NOW,
    due: (from, to) =>
      Promise.resolve((opts.rows ?? [row()]).filter((r) => r.current_period_end! > from && r.current_period_end! <= to)),
    reminded: (id, end) => Promise.resolve(written.has(`${id}|${end}`)),
    seats: () => Promise.resolve(opts.seats ?? []),
    prices: () => Promise.resolve({ 1: 2900, 2: 4900 }),
    remind: (a) => {
      const key = `${a.subscriptionId}|${a.periodEnd}`;
      if (written.has(key)) return Promise.resolve(null);
      written.add(key);
      const id = `00000000-0000-4000-9000-${String(notifications.length).padStart(12, "0")}`;
      notifications.push({ id, consumerId: a.consumerId, role: a.role, amountCents: a.amountCents, currency: a.currency });
      return Promise.resolve(id);
    },
    push: (notificationId, consumerId) => {
      pushes.push({ notificationId, consumerId });
      return Promise.resolve();
    },
  };
  return { deps, notifications, pushes, stripeCalls: () => stripeCalls };
}

Deno.test("a renewal seven days out: one push on the first run, nothing on the second", async () => {
  const h = harness();
  const first = await runRenewalReminders(h.deps);
  assertEquals(first.sent, 1);
  assertEquals(h.pushes.length, 1);
  assertEquals(h.notifications[0], { id: h.pushes[0].notificationId, consumerId: PAYER, role: "payer", amountCents: 2900, currency: "USD" });

  const second = await runRenewalReminders(h.deps);
  assertEquals(second.sent, 0);
  assertEquals(second.already, 1);
  assertEquals(h.pushes.length, 1);
  assertEquals(h.stripeCalls(), 1); // the second run never reaches Stripe
});

Deno.test("two runs at once: the writer's unique key lets one push through", async () => {
  const h = harness();
  // Both pass the cheap read before either writes.
  const reminded = h.deps.reminded;
  h.deps.reminded = () => Promise.resolve(false);
  await Promise.all([runRenewalReminders(h.deps), runRenewalReminders(h.deps)]);
  h.deps.reminded = reminded;
  assertEquals(h.pushes.length, 1);
});

Deno.test("after a claim the owner is told, not the payer", async () => {
  const h = harness({ seats: [ownerSeat(OWNER)] });
  await runRenewalReminders(h.deps);
  assertEquals(h.pushes.map((p) => p.consumerId), [OWNER]);
  assertEquals(h.notifications[0].role, "owner");
});

Deno.test("flag off: nothing read, nothing sent", async () => {
  const h = harness({ flag: false });
  const report = await runRenewalReminders(h.deps);
  assertEquals(report.skipped, "flag_off");
  assertEquals(h.stripeCalls(), 0);
  assertEquals(h.pushes.length, 0);
});

Deno.test("Stripe says renewal is off, or another period: no reminder", async () => {
  for (const sub of [stripeSub({ cancel_at_period_end: true }), stripeSub({ status: "canceled" }), stripeSub({ items: { data: [{ current_period_end: Date.parse(PERIOD_END) / 1000 + 86400, price: { unit_amount: 2900, currency: "usd" } }] } })]) {
    const h = harness({ sub });
    const report = await runRenewalReminders(h.deps);
    assertEquals(report.stripe_differs, 1);
    assertEquals(h.pushes.length, 0);
  }
});

Deno.test("a renewal further than seven days out waits", async () => {
  const h = harness({ rows: [row({ current_period_end: "2027-06-02T16:00:01.000Z" })] });
  await runRenewalReminders(h.deps);
  assertEquals(h.pushes.length, 0);
});

Deno.test("the price is what Stripe will charge; Admin › Pricing when Stripe does not say", () => {
  assertEquals(stripeRenewalPrice(stripeSub()), { amountCents: 2900, currency: "USD" });
  assertEquals(stripeRenewalPrice({ items: { data: [{ quantity: 2, price: { unit_amount: 100, currency: "mxn" } }] } }), { amountCents: 200, currency: "MXN" });
  assertEquals(stripeRenewalPrice({ items: { data: [{ price: { unit_amount: null } }] } }), null);
});

Deno.test("a stored row becomes its push; a row missing its words is not pushed", () => {
  const event = premierRenewalPushEvent({
    notificationId: "00000000-0000-4000-9000-000000000001",
    consumerId: PAYER,
    payload: { key: SUB, tier: 1, renews_at: PERIOD_END, amount_cents: 2900, currency: "USD", role: "payer" },
  });
  assertEquals(event?.eventType, "premier_renewal_reminder");
  assertEquals(event?.subjectId, SUB);
  assertEquals(premierRenewalPushEvent({ notificationId: "x", consumerId: PAYER, payload: {} }), null);
});

Deno.test("MESITA-6482: a scheduled take-over's first charge is reminded once, to its payer, who can cancel it in Me › Plan", async () => {
  // The owner scheduled it; Stripe holds it `trialing` until the period end.
  const scheduled = row({ payer_id: OWNER, status: "scheduled", tier: 2 });
  const h = harness({
    rows: [scheduled],
    seats: [ownerSeat(OWNER)],
    sub: stripeSub({ status: "trialing", metadata: { place_id: PLACE, payer_id: OWNER } }),
  });
  const first = await runRenewalReminders(h.deps);
  assertEquals([first.sent, first.stripe_differs], [1, 0]);
  assertEquals(h.notifications.map((n) => [n.consumerId, n.role, n.amountCents]), [[OWNER, "payer", 2900]]);
  const second = await runRenewalReminders(h.deps);
  assertEquals([second.sent, second.already], [0, 1], "never twice");

  // Stripe no longer trialing (cancelled): nothing.
  const gone = harness({ rows: [scheduled], sub: stripeSub({ status: "canceled" }) });
  assertEquals((await runRenewalReminders(gone.deps)).sent, 0);
});
