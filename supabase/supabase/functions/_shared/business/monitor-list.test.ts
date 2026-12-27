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

// MESITA-5876: the Vouchers page carries the ticket's invoice line as saved in
// Admin › Translation (legal copy, B6), and with nothing stored, its
// default; the owner's staff_refund line stays refund_note, never the invoice.
for (const stored of [true, false]) {
  Deno.test(`a Vouchers page carries the invoice line ${stored ? "as stored" : "as its default when nothing is stored"}`, async () => {
    const invoice = { en: "Invoices come from the restaurant.", es: "La factura la da el restaurante." };
    const a = fakeAdmin({
      rpc: () => ({ data: { rows: [], next: null } }),
      table: (op: FakeOp): FakeResult => {
        if (op.table === "places") return { data: { id: PLACE, name: "La Terraza", state: "live", boost_tier: 0, timezone: "America/Mexico_City" } };
        if (op.table === "app_texts" && stored) {
          return { data: [{ key: "invoice", language: "en", value: invoice.en }, { key: "invoice", language: "es-MX", value: invoice.es }] };
        }
        return { data: [] };
      },
    });
    const res = await listMonitor(a.client, { place_id: PLACE, kind: "vouchers" }, { rank: 0, at: "2026-12-05T00:00:00+00:00", id: PLACE });
    const body = await res.json();
    assertEquals(
      body.invoice_note,
      stored ? invoice : { en: "Need an invoice? Ask the restaurant directly.", es: "¿Necesitas factura? Pídela directamente al restaurante." },
    );
    assert(body.refund_note.en.startsWith("Voucher purchases are not refunded."));
  });
}

// MESITA-5850: the list read says the currency, so no screen guesses one. A
// wrong label on money is a wrong amount to whoever reads it.
Deno.test("a USD place's page says USD, a visit takes the place's currency and a row that carries one keeps its own", async () => {
  const visit = { id: "b1", at: "2026-12-04T18:00:00+00:00", payload: { status: "paid", bill_cents: 2_900, tip_cents: 0 }, links: [] };
  const gift = { id: "g1", at: "2026-12-04T18:00:00+00:00", payload: { status: "claimed", amount_cents: 5_000, currency: "mxn" }, links: [] };
  const a = fakeAdmin({
    rpc: () => ({ data: { rows: [visit, gift], next: null } }),
    table: (op: FakeOp): FakeResult =>
      op.table === "places" ? { data: { id: PLACE, name: "The Terrace", state: "live", boost_tier: 0, timezone: "America/New_York", currency: "usd" } } : { data: [] },
  });
  const res = await listMonitor(a.client, { place_id: PLACE, kind: "visits" }, { rank: 0, at: "2026-12-05T00:00:00+00:00", id: PLACE });
  const body = await res.json();
  assertEquals(body.currency, "USD");
  assertEquals(body.rows.map((r: { currency: string }) => r.currency), ["USD", "MXN"]);
  // The payload goes out as the list read it.
  assertEquals(body.rows[0].payload, visit.payload);
  assertEquals(body.rows[1].payload, gift.payload);
});

// MESITA-8065: a visit's card part is asked for by name, and only where
// Rewards is on; a switch that cannot be read is a retry, never bills alone.
function rewardsAdmin(config: { data?: unknown; error?: { message: string } }) {
  return fakeAdmin({
    rpc: () => ({ data: { rows: [], next: null } }),
    table: (op: FakeOp): FakeResult => {
      if (op.table === "places") return { data: { id: PLACE, name: "La Terraza", state: "live", boost_tier: 0, timezone: "America/Mexico_City" } };
      if (op.table === "app_config") return config as FakeResult;
      return { data: [] };
    },
  });
}
const visits = (a: ReturnType<typeof rewardsAdmin>, rewards: boolean) =>
  listMonitor(a.client, { place_id: PLACE, kind: "visits", no_analytics: true, rewards }, { rank: 0, at: "2026-12-05T00:00:00+00:00", id: PLACE });

Deno.test("Visits names p_rewards only for a client that asks where Rewards is on", async () => {
  const on = rewardsAdmin({ data: { capabilities_config: { rewards: true } } });
  const asked = await (await visits(on, true)).json();
  assertEquals(asked.rewards, true);
  assertEquals(on.rpcs.find((c) => c.name === "place_monitor_list")?.args.p_rewards, true);

  const quiet = rewardsAdmin({ data: { capabilities_config: { rewards: true } } });
  const plain = await (await visits(quiet, false)).json();
  assert(!("rewards" in plain));
  assert(!("p_rewards" in (quiet.rpcs.find((c) => c.name === "place_monitor_list")?.args ?? {})));

  const off = rewardsAdmin({ data: { capabilities_config: { rewards: false } } });
  assert(!("rewards" in await (await visits(off, true)).json()));
  assert(!("p_rewards" in (off.rpcs.find((c) => c.name === "place_monitor_list")?.args ?? {})));
});

Deno.test("Visits with the Rewards switch unreadable is a retry, and nothing is listed", async () => {
  const a = rewardsAdmin({ error: { message: "down" } });
  const original = console.error;
  console.error = () => {};
  try {
    const res = await visits(a, true);
    assertEquals(res.status, 503);
    assertEquals(a.rpcs.filter((c) => c.name === "place_monitor_list").length, 0);
  } finally {
    console.error = original;
  }
});

// MESITA-7789: a list that never asks for the card part names six arguments.
// A call that names an argument the function lacks finds no function, and the
// list answers 500, which no build catches.
Deno.test("the list read names six arguments unless the card part is asked for", async () => {
  const a = admin();
  await page(a);
  const calls = a.rpcs.filter((c) => c.name === "place_monitor_list");
  assertEquals(calls.length, 1);
  assertEquals(Object.keys(calls[0].args).sort(), ["p_before", "p_customer", "p_id", "p_kind", "p_livemode", "p_place_id"]);
});

Deno.test("an MXN place's rows say MXN", async () => {
  const { body } = await page(admin());
  assertEquals((body as unknown as { currency: string }).currency, "MXN");
  assert(body.rows.every((r) => r.currency === "MXN"));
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
