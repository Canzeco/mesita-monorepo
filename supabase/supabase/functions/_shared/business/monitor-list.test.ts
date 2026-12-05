// MESITA-5652: the money breakdown is a side read of the Monitor's Vouchers
// list. It asks for at most 100 ids per query, and when it fails the rows
// still go out, without the breakdown keys (a list that 500s is a crash a
// build cannot catch).
import { assert, assertEquals } from "jsr:@std/assert@1";
import { listMonitor, SIDE_CHUNK } from "./monitor-list.ts";
import { fakeAdmin, type FakeOp, type FakeResult } from "../testing/fake-admin.ts";

const PLACE = "11111111-1111-4111-8111-111111111111";
const PAYLOAD = { status: "paid", ticket_status: "paid_bonus_pending", voucher: "voucher_1000", amount_cents: 100_000, bonus_cents: 15_000, refunded_cents: 0, currency: "mxn" };
const ROWS = Array.from({ length: 500 }, (_, i) => ({ id: `v${i}`, at: "2026-12-04T18:00:00+00:00", payload: PAYLOAD, links: [] }));
const BREAKDOWN_KEYS = [
  "paid_cents", "place_share_cents", "mesita_share_cents", "credits_now_cents", "bonus_available_at", "credit_line_cents", "payment_method",
];

type Fail = "purchases" | "bonus" | "throw" | null;

function admin(fail: Fail = null) {
  return fakeAdmin({
    rpc: () => ({ data: { rows: ROWS, next: null } }),
    table: (op: FakeOp): FakeResult => {
      if (op.table === "places") return { data: { id: PLACE, name: "La Terraza", state: "live", boost_tier: 0, timezone: "America/Mexico_City" } };
      if (op.table === "wallet_purchases") {
        if (fail === "throw") throw new Error("fetch failed");
        if (fail === "purchases") return { error: { message: "purchases down" } };
        return {
          data: (op.filters["id:in"] as string[]).map((id) => ({
            id, amount_cents: 100_000, bonus_cents: 15_000, application_fee_cents: 5_000, pay_source: "card", pay_with: null,
          })),
        };
      }
      if (op.table === "wallet_entries") {
        if (fail === "bonus") return { error: { message: "entries down" } };
        return { data: (op.filters["purchase_id:in"] as string[]).map((id) => ({ purchase_id: id, available_at: "2026-12-04T21:00:00+00:00" })) };
      }
      return { data: [] };
    },
  });
}

/** A later page (`before` set): the list alone, no analytics. */
async function page(a: ReturnType<typeof admin>) {
  const errors: string[] = [];
  const original = console.error;
  console.error = (...args: unknown[]) => void errors.push(args.map(String).join(" "));
  try {
    const res = await listMonitor(a.client, { place_id: PLACE, kind: "vouchers" }, { rank: 0, at: "2026-12-05T00:00:00+00:00", id: PLACE });
    // deno-lint-ignore no-explicit-any
    return { res, body: (await res.json()) as { ok: boolean; rows: any[] }, errors };
  } finally {
    console.error = original;
  }
}

Deno.test("a page of 500 vouchers reads its money at most 100 ids a query, and every row answers its breakdown", async () => {
  const a = admin();
  const { res, body, errors } = await page(a);
  assertEquals(res.status, 200);
  assertEquals(errors, []);
  for (const [table, column] of [["wallet_purchases", "id:in"], ["wallet_entries", "purchase_id:in"]]) {
    const sizes = a.ops.filter((op) => op.table === table).map((op) => (op.filters[column] as string[]).length);
    assertEquals(sizes, [100, 100, 100, 100, 100]);
    assert(sizes.every((n) => n <= SIDE_CHUNK));
  }
  assertEquals(body.rows.length, 500);
  for (const row of [body.rows[0], body.rows[499]]) {
    assertEquals(row.payload.paid_cents, 100_000);
    assertEquals(row.payload.place_share_cents, 95_000);
    assertEquals(row.payload.mesita_share_cents, 5_000);
    assertEquals(row.payload.bonus_available_at, "2026-12-04T21:00:00+00:00");
  }
});

for (const fail of ["purchases", "bonus", "throw"] as const) {
  Deno.test(`the money read failing (${fail}) still answers the Vouchers rows, without the breakdown keys, and logs`, async () => {
    const { res, body, errors } = await page(admin(fail));
    assertEquals(res.status, 200);
    assertEquals(body.ok, true);
    assertEquals(body.rows.length, 500);
    for (const row of body.rows) {
      // What the list read is all there; no half breakdown.
      assertEquals(row.payload, PAYLOAD);
      for (const key of BREAKDOWN_KEYS) assert(!(key in row.payload));
    }
    assertEquals(errors.length, 1);
    assert(errors[0].includes("breakdown") && errors[0].includes(PLACE));
  });
}
