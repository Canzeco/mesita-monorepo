// The Wallet's reads by id (MESITA-5612): a heavy guest's wallet stays whole.

import { assertEquals } from "jsr:@std/assert@1";
import type { SupabaseClient } from "jsr:@supabase/supabase-js@2";
import { ID_CHUNK } from "../core/postgrest.ts";
import { FAILED_PURCHASE_SHOWN_MS, type PurchaseRow, readByIds, readShownPurchases, uncreditedPurchases } from "./wallet-read.ts";
import { balancesOf, type Entry, ticketStatusesOf, withTicketStatus } from "./wallet.ts";

type Row = { id: string };

/** A database of `rows` per table that answers `.in("id", ids)` and keeps
 *  every request's ids. `failOn` fails the request holding that id. */
function fakeAdmin(rows: Record<string, Row[]>, failOn?: string) {
  const requests: Array<{ table: string; ids: string[] }> = [];
  const admin = {
    from: (table: string) => ({
      select: (_columns: string) => ({
        in: (_column: string, ids: string[]) => {
          requests.push({ table, ids });
          if (failOn && ids.includes(failOn)) return Promise.resolve({ data: null, error: { message: "boom" } });
          const wanted = new Set(ids);
          return Promise.resolve({ data: (rows[table] ?? []).filter((r) => wanted.has(r.id)), error: null });
        },
      }),
    }),
  } as unknown as SupabaseClient;
  return { admin, requests };
}

/** Purchase `n` of a guest: odd ones abandoned, even ones paid, `refunded`
 *  cents given back to the card. */
const purchase = (n: number, refunded: number | null = null): PurchaseRow => ({
  id: `p${n}`,
  refunded_cents: refunded,
  status: refunded ? "partly_refunded" : n % 2 ? "expired" : "paid",
  dispute_status: null,
  paid_at: refunded || n % 2 === 0 ? "2026-01-01T00:00:00Z" : null,
});

const line = (purchaseId: string, at: string): Entry =>
  ({
    place_id: "place",
    kind: "purchase",
    amount_cents: 10000,
    currency: "mxn",
    created_at: at,
    available_at: null,
    purchase_id: purchaseId,
  }) as Entry;

Deno.test("a guest with more than 1,000 purchases reads refunded_cents on a line older than the newest 1,000", async () => {
  // 1,500 purchases, p0 the newest; the ledger read's page holds p0…p999.
  // p1200 gave 2,500 back to the card and is past that page.
  const all = Array.from({ length: 1500 }, (_, n) => purchase(n, n === 1200 ? 2500 : n === 4 ? 700 : null));
  const { admin, requests } = fakeAdmin({ wallet_purchases: all });
  const entries = [line("p4", "2026-11-01T00:00:00Z"), line("p1200", "2026-02-01T00:00:00Z")];

  const res = await readShownPurchases(admin, entries, all.slice(0, 1000));
  assertEquals(res.error, null);
  assertEquals(requests, [{ table: "wallet_purchases", ids: ["p1200"] }]);

  const refunded = new Map(res.data.filter((r) => (r.refunded_cents ?? 0) > 0).map((r) => [r.id, r.refunded_cents as number]));
  const now = Date.parse("2026-12-01T00:00:00Z");
  const shown = balancesOf(entries, now, new Map(), refunded)[0].entries;
  assertEquals(shown.map((e) => [e.purchase_id, e.refunded_cents]), [["p4", 700], ["p1200", 2500]]);
  // Its catalog status is read too, never null.
  const statuses = ticketStatusesOf(res.data, [], entries, now);
  assertEquals(shown.map((e) => withTicketStatus(e, statuses).ticket_status), ["refunded", "refunded"]);
});

Deno.test("an ordinary guest's purchases cost no request", async () => {
  const newest = [purchase(0), purchase(2)];
  const { admin, requests } = fakeAdmin({ wallet_purchases: newest });
  const res = await readShownPurchases(admin, [line("p0", "2026-11-01T00:00:00Z"), { purchase_id: null }], newest);
  assertEquals(res, { data: newest, error: null });
  assertEquals(requests, []);
});

Deno.test("a read by id never sends more than ID_CHUNK ids in one request and returns every row", async () => {
  const gifts = Array.from({ length: 2 * ID_CHUNK + 50 }, (_, n) => ({ id: `g${n}`, status: "claimed" }));
  const { admin, requests } = fakeAdmin({ wallet_gifts: gifts });
  const res = await readByIds<{ id: string; status: string }>(admin, "wallet_gifts", "id, status", gifts.map((g) => g.id));
  assertEquals(requests.map((r) => r.ids.length), [ID_CHUNK, ID_CHUNK, 50]);
  assertEquals(res.error, null);
  assertEquals(res.data.map((g) => g.id), gifts.map((g) => g.id));
});

Deno.test("no ids, no request; one failed request fails the whole read", async () => {
  const none = fakeAdmin({});
  assertEquals(await readByIds(none.admin, "wallet_gifts", "id, status", []), { data: [], error: null });
  assertEquals(none.requests, []);

  const ids = Array.from({ length: ID_CHUNK + 1 }, (_, n) => `p${n}`);
  const failing = fakeAdmin({ wallet_purchases: ids.map((id) => ({ id })) }, `p${ID_CHUNK}`);
  assertEquals(await readByIds(failing.admin, "wallet_purchases", "id", ids), { data: [], error: { message: "boom" } });
  // A purchase read that fails is an error, never a line with no refund.
  const res = await readShownPurchases(failing.admin, [{ purchase_id: `p${ID_CHUNK}` }], []);
  assertEquals(res.error, { message: "boom" });
});

// MESITA-6776: a purchase with no credit has no ledger line; the read lists it
// so the guest's Tickets show it (money may be gone while it is unsettled).
Deno.test("an uncredited purchase reaches Tickets: Processing while open or never paid under review, Failed for 7 days", () => {
  const now = Date.parse("2026-12-12T12:00:00Z");
  const ago = (ms: number) => new Date(now - ms).toISOString();
  const p = (id: string, status: string, over: Partial<PurchaseRow> = {}): PurchaseRow => ({
    id,
    status,
    refunded_cents: null,
    dispute_status: null,
    paid_at: null,
    place_id: "pl",
    voucher: "voucher_200",
    amount_cents: 20000,
    bonus_cents: 4000,
    currency: "mxn",
    created_at: ago(60_000),
    ...over,
  });
  const out = uncreditedPurchases([
    p("open", "open", { created_at: ago(1000) }),
    p("opening", "opening", { created_at: ago(2000) }),
    p("review", "needs_review", { created_at: ago(30 * 24 * 3_600_000) }),
    p("review_paid", "needs_review", { paid_at: ago(1) }),
    p("failed", "failed"),
    p("expired", "expired"),
    p("old_failed", "failed", { created_at: ago(FAILED_PURCHASE_SHOWN_MS + 1) }),
    p("paid", "paid", { paid_at: ago(1) }),
    p("refunded", "refunded", { paid_at: ago(1) }),
    p("bid", "open", { voucher: "bid" }),
  ], now);
  assertEquals(out.map((t) => [t.purchase_id, t.ticket_status]), [
    ["open", "processing"],
    ["opening", "processing"],
    ["failed", "failed"],
    ["expired", "failed"],
    ["review", "processing"],
  ]);
  assertEquals(out[0], {
    purchase_id: "open",
    place_id: "pl",
    voucher: "voucher_200",
    amount_cents: 20000,
    bonus_cents: 4000,
    currency: "mxn",
    created_at: ago(1000),
    ticket_status: "processing",
  });
});
