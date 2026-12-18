// MESITA-6477, MESITA-7315 (data loss): a closed guest's Stripe customer is
// deleted at the close; one Stripe refused stays with its mapping row until
// cron-premier-sync's sweep deletes it. Premier subscriptions no longer keep
// a customer: none exist.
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
function world(opts: { customers: Row[]; customersReadFails?: boolean }) {
  const tables: Record<string, ReturnType<typeof memTable>> = {
    consumer_stripe_customers: memTable(opts.customers, opts.customersReadFails),
    // One booking: the close is the soft one, the path that keeps a refused customer's row.
    reservations: memTable([{ consumer_id: PAYER }]),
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
const customer = (deleted_at: string | null, livemode = false, consumer_id = PAYER, stripe_customer = "cus_payer"): Row => ({
  consumer_id,
  livemode,
  stripe_customer,
  consumers: { deleted_at },
});
const NO_PLAN = { endPlan: () => Promise.resolve({ ok: true as const, ended: [] }) };

Deno.test("closing a guest deletes their Stripe customer at once (MESITA-7315)", async () => {
  const customers = [customer(null)];
  const w = world({ customers });
  const res = await deleteConsumerAccount(w.admin, PAYER, { ...NO_PLAN, stripeFor: () => w.stripe });
  assert(res.ok);
  assertEquals(res.mode, "soft");
  assertEquals(w.calls, ["DELETE customers/cus_payer"]);
  assertEquals(customers.length, 0);
});

Deno.test("a customer Stripe refuses at the close keeps its row, and the sweep deletes it later (MESITA-6477)", async () => {
  const customers = [customer(null)];
  const w = world({ customers });
  const refusing: StripeCall = () => Promise.reject(new Error("stripe down"));
  const res = await deleteConsumerAccount(w.admin, PAYER, { ...NO_PLAN, stripeFor: () => refusing });
  assert(res.ok);
  assertEquals(customers.length, 1, "the mapping row stays for the sweep");

  (customers[0].consumers as Row).deleted_at = "2026-12-09T10:00:00.000Z";
  const swept = await sweepClosedPayerCustomers(w.admin, w.stripe, false, 100);
  assertEquals(swept, { deleted: 1, failed: 0 });
  assertEquals(w.calls, ["DELETE customers/cus_payer"]);
  assertEquals(customers.length, 0);
});

Deno.test("the sweep never touches an open account's customer, nor another mode's (MESITA-6477)", async () => {
  const OTHER = "22222222-2222-4222-8222-222222222222";
  const customers = [
    customer(null, false, OTHER, "cus_open"),
    customer("2026-12-09T10:00:00.000Z", true, PAYER, "cus_live"),
  ];
  const w = world({ customers });
  const res = await sweepClosedPayerCustomers(w.admin, w.stripe, false, 100);
  assertEquals(res, { deleted: 0, failed: 0 });
  assertEquals(w.calls, []);
  assertEquals(customers.length, 2);
});

Deno.test("a customer Stripe will not delete keeps its row for the next sweep (MESITA-6477)", async () => {
  const customers = [customer("2026-12-09T10:00:00.000Z")];
  const w = world({ customers });
  const refusing: StripeCall = () => Promise.reject(new Error("stripe down"));
  const res = await sweepClosedPayerCustomers(w.admin, refusing, false, 100);
  assertEquals(res, { deleted: 0, failed: 1 });
  assertEquals(customers.length, 1);
});

Deno.test("a sweep whose read fails deletes nothing (MESITA-6477)", async () => {
  const customers = [customer("2026-12-09T10:00:00.000Z")];
  const w = world({ customers, customersReadFails: true });
  const res = await sweepClosedPayerCustomers(w.admin, w.stripe, false, 100);
  assertEquals(res, { deleted: 0, failed: 1 });
  assertEquals(w.calls, []);
  assertEquals(customers.length, 1);
});
