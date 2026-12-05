// MESITA-3688 — consumer-visits-list: whose paid bills, which mode, what leaves (MESITA-5452: pay_bills).

import { assert, assertEquals } from "jsr:@std/assert@1";
import type { SupabaseClient } from "jsr:@supabase/supabase-js@2";
import { listVisits, VISITS_LIMIT } from "./list-visits.ts";
import { LIST_PART_COLUMNS } from "./tab.ts";

type Call = { table: string; select: string; filters: Array<[string, string, unknown]>; limit?: number };

const ME = "00000000-0000-4000-8000-000000000001";
const PLACE = "00000000-0000-4000-8000-0000000000aa";
const FUTURE = new Date(Date.now() + 3_600_000).toISOString();

function tab(i: number, extra: Record<string, unknown> = {}) {
  return {
    id: `00000000-0000-4000-8000-${String(i).padStart(12, "0")}`,
    place_id: PLACE,
    status: "paid",
    currency: "mxn",
    livemode: false,
    bill_cents: 30000,
    tip_cents: 0,
    ticket: `T${i}`,
    paid_at: FUTURE,
    deadline_at: FUTURE,
    created_at: FUTURE,
    updated_at: FUTURE,
    held_at: FUTURE,
    tender: "cash",
    credit_cents: 0,
    cash_cents: 30000,
    card_cents: 0,
    charging_at: FUTURE,
    end_reason: null,
    // Columns a careless select would carry; the view must drop them.
    token_hash: "f".repeat(64),
    staff_key_hash: "e".repeat(64),
    consumer_id: ME,
    ...extra,
  };
}

/** A query builder that records each call and answers from `rows`. */
function stub(rows: { tabs: unknown[]; parts?: unknown[] | Error }) {
  const calls: Call[] = [];
  const client = {
    from(table: string) {
      const call: Call = { table, select: "", filters: [] };
      calls.push(call);
      const answer = () => {
        if (table === "pay_bills") return { data: rows.tabs.slice(0, call.limit ?? rows.tabs.length), error: null };
        if (table === "wallet_payments") {
          return rows.parts instanceof Error ? { data: null, error: { message: rows.parts.message } } : { data: rows.parts ?? [], error: null };
        }
        return { data: [{ id: PLACE, slug: "orinoco", name: "Orinoco", profile_photo: "p.jpg", boost_tier: 0 }], error: null };
      };
      const q: Record<string, unknown> = {
        select(s: string) { call.select = s; return q; },
        eq(c: string, v: unknown) { call.filters.push(["eq", c, v]); return q; },
        is(c: string, v: unknown) { call.filters.push(["is", c, v]); return q; },
        lt(c: string, v: unknown) { call.filters.push(["lt", c, v]); return q; },
        in(c: string, v: unknown) { call.filters.push(["in", c, v]); return q; },
        or(v: string) { call.filters.push(["or", "", v]); return q; },
        order() { return q; },
        limit(n: number) { call.limit = n; return q; },
        then(resolve: (v: unknown) => void) { resolve(answer()); },
      };
      return q;
    },
  };
  return { client: client as unknown as SupabaseClient, calls };
}

Deno.test("a guest lists only their own tabs, in the wallet's money mode", async () => {
  const { client, calls } = stub({ tabs: [tab(1)] });
  await listVisits(client, ME, true, Date.now());
  const tabs = calls.find((c) => c.table === "pay_bills")!;
  assertEquals(tabs.filters.filter((f) => f[0] === "eq"), [["eq", "consumer_id", ME], ["eq", "livemode", true], ["eq", "status", "paid"]]);
});

Deno.test("nothing secret leaves: no hashes, proof tokens or consumer id", async () => {
  const { client, calls } = stub({ tabs: [tab(1)], parts: [{ id: "p1", bill_id: tab(1).id, status: "paid", paid_at: FUTURE, proof_token: "secret" }] });
  const res = await listVisits(client, ME, false, Date.now());
  assert(res.ok);
  const out = JSON.stringify(res);
  for (const word of ["token_hash", "staff_key_hash", "proof_token", "consumer_id", "secret"]) assert(!out.includes(word), word);
  assertEquals(calls.find((c) => c.table === "wallet_payments")!.select, LIST_PART_COLUMNS);
  assertEquals(res.visits[0].part_payment_ids, ["p1"]);
  assertEquals(res.visits[0].place, { id: PLACE, name: "Orinoco", slug: "orinoco", photo_url: "p.jpg" });
});

Deno.test("51 tabs come back as 50 and truncated", async () => {
  const { client } = stub({ tabs: Array.from({ length: VISITS_LIMIT + 1 }, (_, i) => tab(i + 1)) });
  const res = await listVisits(client, ME, false, Date.now());
  assert(res.ok);
  assertEquals([res.visits.length, res.truncated], [50, true]);
});

Deno.test("a failed parts read fails the whole call", async () => {
  const { client } = stub({ tabs: [tab(1)], parts: new Error("boom") });
  const res = await listVisits(client, ME, false, Date.now());
  assertEquals(res.ok ? null : res.error, "parts: boom");
});

Deno.test("an accepted bill past its time reads the step expired", async () => {
  const past = new Date(Date.now() - 60_000).toISOString();
  const { client } = stub({ tabs: [tab(1, { status: "accepted", paid_at: null, charging_at: null, deadline_at: past })], parts: [] });
  const res = await listVisits(client, ME, false, Date.now());
  assertEquals(res.ok ? res.visits[0].state : null, "expired");
});

Deno.test("MESITA-3772: the app's origin and verified_at keep their shape (verified = paid)", async () => {
  const { client, calls } = stub({ tabs: [tab(1, { status: "accepted", paid_at: null }), tab(2)] });
  const res = await listVisits(client, ME, false, Date.now());
  assert(res.ok);
  assert(calls.find((c) => c.table === "pay_bills")!.select.includes("paid_at"));
  assertEquals(res.visits.map((v) => [v.origin, v.verified_at, v.expires_at]), [["guest", null, FUTURE], ["guest", FUTURE, FUTURE]]);
});

Deno.test("MESITA-5230: only a paid bill is a visit; an unfinished one is never read", async () => {
  const { client, calls } = stub({ tabs: [tab(1)], parts: [] });
  const res = await listVisits(client, ME, false, Date.now());
  assert(res.ok);
  assertEquals(calls.find((c) => c.table === "pay_bills")!.filters.filter((f) => f[0] === "eq" && f[1] === "status"), [["eq", "status", "paid"]]);
});

Deno.test("MESITA-4595: `before` pages the visits back from that instant", async () => {
  const at = "2026-11-14T12:00:00.000Z";
  const { client, calls } = stub({ tabs: [tab(1)] });
  await listVisits(client, ME, false, Date.now(), at);
  assertEquals(calls.find((c) => c.table === "pay_bills")!.filters.filter((f) => f[0] === "lt"), [["lt", "created_at", at]]);
  const first = stub({ tabs: [tab(1)] });
  await listVisits(first.client, ME, false, Date.now());
  assertEquals(first.calls.flatMap((c) => c.filters).filter((f) => f[0] === "lt"), []);
});

Deno.test("MESITA-5810: a visit carries the catalog status and the handshake step, no older tab word; a paid bill is Completed with no reason", async () => {
  const { client } = stub({ tabs: [tab(1)], parts: [] });
  const res = await listVisits(client, ME, false, Date.now());
  assert(res.ok);
  assertEquals([res.visits[0].state, res.visits[0].ticket_status, res.visits[0].cancel_reason], ["paid", "completed", null]);
  assertEquals("status" in res.visits[0], false);
});
