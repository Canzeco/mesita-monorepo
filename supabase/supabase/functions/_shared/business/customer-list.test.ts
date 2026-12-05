// MESITA-5869: business-place-customers-list names the place's currency on
// the page and on every row. Since MESITA-5850 the console refuses a list
// without it ("This list is being updated"), so a refactor that drops the
// field blanks Customers, its CSV and the guest card: a crash no build catches.
import { assertEquals } from "jsr:@std/assert@1";
import { listCustomers } from "./customer-list.ts";
import { fakeAdmin, type FakeOp, type FakeResult } from "../testing/fake-admin.ts";

const PLACE = "22222222-2222-4222-8222-222222222222";

function customer(i: number) {
  return {
    customer: `c${i}`, owed_cents: 0, last_seen: "2026-12-04T18:00:00+00:00", guest_name: `Guest ${i}`, guest_email: null,
    face: null, saved: false, visits: 1, spent_cents: 10_000, vouchers: 0,
  };
}

/** A place with `currency`, whose customers come in two RPC pages. */
function admin(currency: string | null) {
  return fakeAdmin({
    table: (op: FakeOp): FakeResult => {
      if (op.table === "places") {
        return { data: { id: PLACE, name: "La Terraza", state: "live", boost_tier: 0, timezone: "America/Mexico_City", currency } };
      }
      return { data: null };
    },
    rpc: (name: string, args: Record<string, unknown>): FakeResult => {
      if (name !== "place_customers") return { error: { message: `unexpected rpc ${name}` } };
      return args.p_before == null
        ? { data: { count: 3, owed_cents: 0, rows: [customer(1), customer(2)], next: { owed: 0, last_seen: "2026-12-04T18:00:00+00:00", key: "c2" } } }
        : { data: { count: 3, owed_cents: 0, rows: [customer(3)], next: null } };
    },
  });
}

// deno-lint-ignore no-explicit-any
type Body = { ok: boolean; currency?: string; rows: any[]; next: unknown; analytics?: { customers: number } };

async function list(currency: string | null, before: { owed: number; last_seen: string; key: string } | null = null) {
  const a = admin(currency);
  const res = await listCustomers(a.client, { place_id: PLACE }, before);
  return { res, body: (await res.json()) as Body, rpcs: a.rpcs };
}

Deno.test("a USD place's first unfiltered load answers USD on the page and on every row, analytics read across pages", async () => {
  const { res, body, rpcs } = await list("usd");
  assertEquals(res.status, 200);
  assertEquals(body.ok, true);
  assertEquals(body.currency, "USD");
  assertEquals(body.rows.length, 2);
  for (const row of body.rows) assertEquals(row.currency, "USD");
  // The analytics read the second page too: the first load is the one that walks the cursor.
  assertEquals(rpcs.length, 2);
  assertEquals(body.analytics?.customers, 3);
});

Deno.test("a USD place's later page (before set) answers USD on the page and on every row", async () => {
  const { res, body, rpcs } = await list("USD", { owed: 0, last_seen: "2026-12-04T18:00:00+00:00", key: "c2" });
  assertEquals(res.status, 200);
  assertEquals(body.currency, "USD");
  assertEquals(body.rows.length, 1);
  for (const row of body.rows) assertEquals(row.currency, "USD");
  assertEquals(rpcs.length, 1);
  assertEquals(body.analytics, undefined);
});

Deno.test("a place whose currency is null answers MXN, the column's default, on the page and on every row", async () => {
  const { res, body } = await list(null);
  assertEquals(res.status, 200);
  assertEquals(body.currency, "MXN");
  assertEquals(body.rows.length, 2);
  for (const row of body.rows) assertEquals(row.currency, "MXN");
});
