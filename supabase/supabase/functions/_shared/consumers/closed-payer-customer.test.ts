// MESITA-6477 (money): closing the account of a guest who pays a Premier
// subscription never deletes the Stripe customer that subscription bills.
// Deleting a Stripe customer cancels its subscriptions at once, so the place
// would lose the paid year with no refund. The customer stays with its
// mapping row until cron-premier-sync's sweep finds the subscription over.
//
// Run: deno test supabase/functions/_shared/consumers/closed-payer-customer.test.ts

import { assert, assertEquals } from "jsr:@std/assert@1";
import type { SupabaseClient } from "jsr:@supabase/supabase-js@2";
import { deleteConsumerAccount, sweepClosedPayerCustomers } from "./delete-history-free.ts";
import type { StripeCall } from "../integrations/stripe/stripe.ts";

type Row = Record<string, unknown>;

function field(row: Row, path: string): unknown {
  return path.split(".").reduce<unknown>((v, k) => (v as Row | null | undefined)?.[k], row);
}

/** An in-memory table behind PostgREST's chain: eq · in · not(is null) · order · limit.
 *  `failReads`: every read but a count fails. */
function memTable(rows: Row[], failReads = false) {
  type Filter = (r: Row) => boolean;
  const read = (filters: Filter[], count: boolean) => {
    const chain = {
      eq: (c: string, v: unknown) => read([...filters, (r) => field(r, c) === v], count),
      in: (c: string, vs: unknown[]) => read([...filters, (r) => vs.includes(field(r, c))], count),
      not: (c: string, op: string, v: unknown) => {
        if (op !== "is" || v !== null) throw new Error(`fake: not(${c}, ${op})`);
        return read([...filters, (r) => field(r, c) != null], count);
      },
      order: () => chain,
      limit: () => chain,
      then: (ok: (v: unknown) => unknown, bad?: (e: unknown) => unknown) => {
        if (failReads && !count) return Promise.resolve({ data: null, count: null, error: { message: "down" } }).then(ok, bad);
        const data = rows.filter((r) => filters.every((f) => f(r)));
        return Promise.resolve(count ? { data: null, count: data.length, error: null } : { data, error: null }).then(ok, bad);
      },
    };
    return chain;
  };
  const del = (filters: Filter[]) => ({
    eq: (c: string, v: unknown) => del([...filters, (r) => field(r, c) === v]),
    then: (ok: (v: unknown) => unknown, bad?: (e: unknown) => unknown) => {
      for (let i = rows.length - 1; i >= 0; i--) if (filters.every((f) => f(rows[i]))) rows.splice(i, 1);
      return Promise.resolve({ error: null }).then(ok, bad);
    },
  });
  return {
    select: (_cols: string, opts?: { count?: string }) => read([], Boolean(opts?.count)),
    delete: () => del([]),
    update: () => ({ eq: () => Promise.resolve({ error: null }) }),
  };
}

/** The world one close and one sweep see. */
function world(opts: { subs: Row[]; customers: Row[]; premierReadFails?: boolean }) {
  const tables: Record<string, ReturnType<typeof memTable>> = {
    premier_subscriptions: memTable(opts.subs, opts.premierReadFails),
    consumer_stripe_customers: memTable(opts.customers),
  };
  const admin = {
    rpc: () => Promise.resolve({ data: 1, error: null }),
    from: (table: string) => tables[table] ?? memTable([]),
    storage: {
      from: () => ({
        list: () => Promise.resolve({ data: [], error: null }),
        remove: () => Promise.resolve({ error: null }),
      }),
    },
    auth: { admin: { updateUserById: () => Promise.resolve({ data: { user: {} }, error: null }) } },
  } as unknown as SupabaseClient;
  const calls: string[] = [];
  const stripe: StripeCall = (method, path) => {
    calls.push(`${method} ${path}`);
    return Promise.resolve({ id: path.split("/")[1], deleted: true });
  };
  return { admin, calls, stripe };
}

const PAYER = "11111111-1111-4111-8111-111111111111";
const sub = (status: string, livemode = false): Row => ({ payer_id: PAYER, status, livemode });
const customer = (deleted_at: string | null, livemode = false, consumer_id = PAYER, stripe_customer = "cus_payer"): Row => ({
  consumer_id,
  livemode,
  stripe_customer,
  consumers: { deleted_at },
});
const NO_PLAN = { endPlan: () => Promise.resolve({ ok: true as const, ended: [] }) };

for (const status of ["active", "past_due", "scheduled", "pending_checkout", "unknown", "pending_scheduled"]) {
  Deno.test(`closing a payer with a ${status} Premier subscription keeps the Stripe customer (MESITA-6477)`, async () => {
    const customers = [customer(null)];
    const w = world({ subs: [sub(status)], customers });
    const res = await deleteConsumerAccount(w.admin, PAYER, { ...NO_PLAN, stripeFor: () => w.stripe });
    assert(res.ok);
    assertEquals(res.mode, "soft");
    assertEquals(w.calls, [], "no DELETE customers: it would cancel the paid year at once");
    assertEquals(customers.length, 1, "the mapping row stays for the sweep");
  });
}

Deno.test("closing a payer whose Premier subscriptions are all over deletes the customer (MESITA-6477)", async () => {
  const customers = [customer(null)];
  const w = world({ subs: [sub("canceled"), sub("refunded_duplicate")], customers });
  const res = await deleteConsumerAccount(w.admin, PAYER, { ...NO_PLAN, stripeFor: () => w.stripe });
  assert(res.ok);
  assertEquals(w.calls, ["DELETE customers/cus_payer"]);
  assertEquals(customers.length, 0);
});

Deno.test("a live subscription in the other mode does not keep this mode's customer (MESITA-6477)", async () => {
  const customers = [customer(null, false)];
  const w = world({ subs: [sub("active", true)], customers });
  const res = await deleteConsumerAccount(w.admin, PAYER, { ...NO_PLAN, stripeFor: () => w.stripe });
  assert(res.ok);
  assertEquals(w.calls, ["DELETE customers/cus_payer"]);
});

Deno.test("a Premier read that fails keeps the customer: unread is not over (MESITA-6477)", async () => {
  const customers = [customer(null)];
  const w = world({ subs: [sub("canceled")], customers, premierReadFails: true });
  const res = await deleteConsumerAccount(w.admin, PAYER, { ...NO_PLAN, stripeFor: () => w.stripe });
  assert(res.ok);
  assertEquals(res.mode, "soft");
  assertEquals(w.calls, []);
  assertEquals(customers.length, 1);
});

Deno.test("the sweep waits while the paid year runs, then deletes the customer once it ends (MESITA-6477)", async () => {
  const subs = [sub("active")];
  const customers = [customer("2026-12-09T10:00:00.000Z")];
  const w = world({ subs, customers });

  const running = await sweepClosedPayerCustomers(w.admin, w.stripe, false, 100);
  assertEquals(running, { deleted: 0, kept: 1, failed: 0 });
  assertEquals(w.calls, []);
  assertEquals(customers.length, 1);

  // The period ends: customer.subscription.deleted moves the row to canceled.
  subs[0].status = "canceled";
  const over = await sweepClosedPayerCustomers(w.admin, w.stripe, false, 100);
  assertEquals(over, { deleted: 1, kept: 0, failed: 0 });
  assertEquals(w.calls, ["DELETE customers/cus_payer"]);
  assertEquals(customers.length, 0);
});

Deno.test("the sweep never touches an open account's customer, nor another mode's (MESITA-6477)", async () => {
  const OTHER = "22222222-2222-4222-8222-222222222222";
  const customers = [
    customer(null, false, OTHER, "cus_open"),
    customer("2026-12-09T10:00:00.000Z", true, PAYER, "cus_live"),
  ];
  const w = world({ subs: [], customers });
  const res = await sweepClosedPayerCustomers(w.admin, w.stripe, false, 100);
  assertEquals(res, { deleted: 0, kept: 0, failed: 0 });
  assertEquals(w.calls, []);
  assertEquals(customers.length, 2);
});

Deno.test("a customer Stripe will not delete keeps its row for the next sweep (MESITA-6477)", async () => {
  const customers = [customer("2026-12-09T10:00:00.000Z")];
  const w = world({ subs: [], customers });
  const refusing: StripeCall = () => Promise.reject(new Error("stripe down"));
  const res = await sweepClosedPayerCustomers(w.admin, refusing, false, 100);
  assertEquals(res, { deleted: 0, kept: 0, failed: 1 });
  assertEquals(customers.length, 1);
});

Deno.test("a sweep whose Premier read fails deletes nothing (MESITA-6477)", async () => {
  const customers = [customer("2026-12-09T10:00:00.000Z")];
  const w = world({ subs: [], customers, premierReadFails: true });
  const res = await sweepClosedPayerCustomers(w.admin, w.stripe, false, 100);
  assertEquals(res, { deleted: 0, kept: 0, failed: 1 });
  assertEquals(w.calls, []);
  assertEquals(customers.length, 1);
});
