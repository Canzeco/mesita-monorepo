// Money read live from many Stripe accounts (MESITA-7452): no entry may be
// skipped or shown twice, one silent account may not take the others down, and
// an amount reads the same in a currency with no cents.

import { assert, assertEquals } from "jsr:@std/assert@1";
import { StripeError } from "../integrations/stripe/stripe.ts";
import { type EntrySource, isEntryCursor, readEntries } from "./stripe-entries.ts";

type Raw = { id: string; created: number; currency?: string; amount?: number; type?: string; source?: unknown };

/** A Stripe that pages `all` (newest first) by starting_after. */
function source(key: string, all: Raw[], over: Partial<EntrySource> & { fail?: () => unknown } = {}): EntrySource {
  const { fail, ...rest } = over;
  return {
    key,
    livemode: true,
    account: key.startsWith("acct_") ? key : null,
    name: key,
    stripe: (_m, _p, params) => {
      const err = fail?.();
      if (err) return Promise.reject(err);
      const from = params?.starting_after ? all.findIndex((t) => t.id === params.starting_after) + 1 : 0;
      const limit = Number(params?.limit);
      return Promise.resolve({ data: all.slice(from, from + limit), has_more: all.length > from + limit });
    },
    ...rest,
  };
}
const many = (prefix: string, n: number, start: number): Raw[] =>
  Array.from({ length: n }, (_, i) => ({ id: `txn_${prefix}${i}`, created: start - i * 10, currency: "mxn", amount: 100, type: "charge" }));

async function walk(sources: EntrySource[]): Promise<string[]> {
  const ids: string[] = [];
  let next: string | null = null;
  for (let i = 0; i < 20; i++) {
    const r = await readEntries(sources, next);
    assert(r.state === "ok");
    ids.push(...r.rows.map((e) => e.id));
    next = r.next;
    if (!next) return ids;
    assert(isEntryCursor(next), next);
  }
  throw new Error("never ended");
}

Deno.test("every entry of every account arrives once, newest first", async () => {
  const a = many("a", 120, 10_000), b = many("b", 30, 9_995), c = many("c", 1, 1);
  const ids = await walk([source("self_live", a), source("acct_B", b), source("acct_C", c)]);
  assertEquals(new Set(ids).size, 151);
  assertEquals(ids, [...a, ...b, ...c].sort((x, y) => y.created - x.created).map((t) => t.id));
});

Deno.test("an account that times out is named, the others still show, and it loses nothing once it answers", async () => {
  let down = true;
  const b = many("b", 60, 9_995);
  const sources = [source("self_live", many("a", 60, 10_000)), source("acct_B", b, { fail: () => down ? new DOMException("timeout", "TimeoutError") : null })];
  const first = await readEntries(sources, null);
  assert(first.state === "ok" && first.next !== null);
  assertEquals(first.incomplete, ["acct_B"]);
  assertEquals(first.rows.length, 50);
  down = false;
  const ids = first.rows.map((r) => r.id);
  for (let next: string | null = first.next; next;) {
    const r = await readEntries(sources, next);
    assert(r.state === "ok");
    ids.push(...r.rows.map((e) => e.id));
    next = r.next;
  }
  assertEquals(new Set(ids).size, 120);
  assertEquals(ids.length, 120);
});

Deno.test("an account that fails on the last page keeps the list open", async () => {
  const r = await readEntries([source("self_live", many("a", 3, 100)), source("acct_B", [], { fail: () => new Error("network") })], null);
  assert(r.state === "ok" && r.next !== null);
  assertEquals(r.next, "self_live:end");
});

Deno.test("an account Stripe refuses is named once and never asked again; none answering is an error", async () => {
  const denied = source("acct_B", [], { fail: () => new StripeError("x", "", "", 403, "no") });
  const r = await readEntries([source("self_live", many("a", 3, 100)), denied], null);
  assert(r.state === "ok");
  assertEquals([r.unavailable, r.incomplete, r.next], [["acct_B"], [], null]);
  assertEquals((await readEntries([denied], null)).state, "stripe_error");
});

Deno.test("yen reads in hundredths, test money is marked, and each row opens its own page in Stripe", async () => {
  const rows = [
    { id: "txn_1", created: 5, currency: "jpy", amount: 1000, type: "charge", source: { id: "ch_1", payment_intent: "pi_1" } },
    { id: "txn_2", created: 4, currency: "usd", amount: 1000, type: "application_fee", source: { id: "fee_1", account: "acct_P" } },
    { id: "txn_3", created: 3, currency: "usd", amount: -1000, type: "payout", source: "po_1" },
  ];
  const own = await readEntries([source("self_test", rows, { livemode: false })], null);
  assert(own.state === "ok");
  assertEquals(own.rows.map((e) => e.amount_cents), [100_000, 1000, -1000]);
  assert(own.rows.every((e) => e.test));
  const base = "https://dashboard.stripe.com/test";
  assertEquals(own.rows.map((e) => e.url), [`${base}/payments/pi_1`, `${base}/connect/accounts/acct_P`, `${base}/payouts/po_1`]);
  const place = await readEntries([source("acct_P", rows)], null);
  assert(place.state === "ok");
  assertEquals(place.rows[0].url, "https://dashboard.stripe.com/connect/accounts/acct_P");
});
