// MESITA-5652: the place names and the bonus times are side reads of the
// admin voucher sales read. They ask for at most 100 ids per query, and a
// failure of either still answers the weeks and the disputes with 200 (a
// list that 500s is a crash a build cannot catch).
import { assert, assertEquals } from "jsr:@std/assert@1";
import { readVoucherSales } from "./voucher-sales-read.ts";
import { SIDE_CHUNK } from "./place-names.ts";
import { fakeAdmin, type FakeOp, type FakeResult } from "../testing/fake-admin.ts";

const PAID_AT = new Date(Date.now() - 2 * 24 * 60 * 60 * 1000).toISOString();
const BONUS_AT = new Date(Date.now() + 60 * 60 * 1000).toISOString();

const SOLD = Array.from({ length: 3 }, (_, i) => ({
  id: `s${i}`, place_id: `p${i}`, voucher: "voucher_200", amount_cents: 10_000, bonus_cents: 1_000, currency: "mxn", paid_at: PAID_AT,
}));
/** A page of 500 disputed purchases, each at its own place. */
const DISPUTED = Array.from({ length: 500 }, (_, i) => ({
  id: `d${i}`, place_id: `p${i}`, voucher: "voucher_1000", amount_cents: 100_000, bonus_cents: 15_000, currency: "mxn", paid_at: PAID_AT,
  status: "paid", dispute_status: "needs_response", disputed_at: PAID_AT,
}));

function admin(fail: { bonus?: boolean; places?: boolean } = {}) {
  return fakeAdmin({
    table: (op: FakeOp): FakeResult => {
      if (op.table === "wallet_purchases") return { data: "dispute_status:not" in op.filters ? DISPUTED : SOLD };
      if (op.table === "places") {
        if (fail.places) return { error: { message: "places down" } };
        return { data: (op.filters["id:in"] as string[]).map((id) => ({ id, name: `Place ${id}` })) };
      }
      if (op.table === "wallet_entries") {
        if (fail.bonus) return { error: { message: "entries down" } };
        return { data: (op.filters["purchase_id:in"] as string[]).map((id) => ({ purchase_id: id, available_at: BONUS_AT })) };
      }
      return { data: [] };
    },
  });
}

async function logged<T>(run: () => Promise<T>): Promise<{ value: T; errors: string[] }> {
  const errors: string[] = [];
  const original = console.error;
  console.error = (...args: unknown[]) => void errors.push(args.map(String).join(" "));
  try {
    return { value: await run(), errors };
  } finally {
    console.error = original;
  }
}

// deno-lint-ignore no-explicit-any
type Body = { ok: boolean; weeks: any[]; disputes: any[] };

Deno.test("500 purchases: the bonus times and the place names are read at most 100 ids a query", async () => {
  const a = admin();
  const { value: res, errors } = await logged(() => readVoucherSales(a.client));
  assertEquals(res.status, 200);
  assertEquals(errors, []);
  const bonus = a.ops.filter((op) => op.table === "wallet_entries").map((op) => (op.filters["purchase_id:in"] as string[]).length);
  assertEquals(bonus, [100, 100, 100, 100, 100]);
  const places = a.ops.filter((op) => op.table === "places").map((op) => (op.filters["id:in"] as string[]).length);
  assertEquals(places.length, 5);
  assert(places.every((n) => n <= SIDE_CHUNK));
  const body = (await res.json()) as Body;
  assertEquals(body.disputes.length, 500);
  assertEquals(body.disputes[0].place_name, `Place ${body.disputes[0].place_id}`);
});

Deno.test("the bonus read failing still answers the weekly sales and the dispute rows with 200, and logs", async () => {
  const healthy = (await (await readVoucherSales(admin().client)).json()) as Body;
  const a = admin({ bonus: true });
  const { value: res, errors } = await logged(() => readVoucherSales(a.client));
  assertEquals(res.status, 200);
  const body = (await res.json()) as Body;
  assertEquals(body.ok, true);
  // Weekly sales never depend on the bonus read.
  assertEquals(body.weeks, healthy.weeks);
  assert(body.weeks.length > 0);
  // Every dispute row is there; only the status worked out from the bonus time may differ.
  assertEquals(body.disputes.length, 500);
  const strip = (rows: Body["disputes"]) => rows.map(({ ticket_status: _t, ...rest }) => rest);
  assertEquals(strip(body.disputes), strip(healthy.disputes));
  assert(body.disputes.every((d) => typeof d.ticket_status === "string" && d.ticket_status.length > 0));
  // One failed query, not five, and the error is in the log.
  assertEquals(a.ops.filter((op) => op.table === "wallet_entries").length, 1);
  assertEquals(errors.length, 1);
  assert(errors[0].includes("bonus_times") && errors[0].includes("entries down"));
});

Deno.test("the place names failing still answers 200: a place shows its id, and the error is logged", async () => {
  const a = admin({ places: true });
  const { value: res, errors } = await logged(() => readVoucherSales(a.client));
  assertEquals(res.status, 200);
  const body = (await res.json()) as Body;
  assertEquals(body.disputes.length, 500);
  assertEquals(body.disputes[0].place_name, body.disputes[0].place_id);
  assertEquals(errors.length, 1);
  assert(errors[0].includes("place_names") && errors[0].includes("places down"));
});

Deno.test("a purchase read failing is still a 500: there are no rows to answer", async () => {
  const a = fakeAdmin({ table: () => ({ error: { message: "purchases down" } }) });
  const { value: res } = await logged(() => readVoucherSales(a.client));
  assertEquals(res.status, 500);
});
