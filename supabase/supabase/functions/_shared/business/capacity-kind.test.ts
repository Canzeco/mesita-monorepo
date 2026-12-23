// MESITA-7712 — a capacity line's kind, standard or special, through the
// helpers every credit-line door shares.
//
// What a failure here would cost: a caller written before kinds existed
// suddenly deciding or requesting Future Sales capacity (the default moved), a
// decision meant for one capacity landing on the other (no kind_mismatch), or
// a standard request writing a different row than it did yesterday.

import { assertEquals } from "jsr:@std/assert@1";
import type { SupabaseClient } from "jsr:@supabase/supabase-js@2";
import {
  capacityKindOf,
  CREDIT_LINE_ERRORS,
  CREDIT_TERMS_VERSION,
  creditLineError,
  type CreditLineRow,
  KIND_MISMATCH,
  markDecisionsSeen,
  parseCapacityKind,
  SPECIAL_TERMS_VERSION,
  termsVersionOf,
  withdrawCreditLine,
} from "./credit-lines.ts";
import { parseCreditLineRequest } from "./credit-lines-parse.ts";
import { type NewLine, type RequestDeps, requestCreditLine } from "./credit-line-request.ts";
import { lineViews, readPlaceLines } from "./credit-lines-views.ts";
import { putApprovedLimitLive } from "./credit-line-go-live.ts";
import { SPECIAL_OFF, specialRequestOff } from "./credit-line-send.ts";
import { LOYALTY_CARDS_TERMS_VERSION } from "./payments-terms.ts";

const REQ = "11111111-1111-4111-8111-111111111111";
const PLACE = "33333333-3333-4333-8333-333333333333";
const OWNER = "55555555-5555-4555-8555-555555555555";

function row(over: Partial<CreditLineRow> = {}): CreditLineRow {
  return {
    id: "22222222-2222-4222-8222-222222222222",
    place_id: PLACE,
    livemode: false,
    request_id: REQ,
    usd_cents: 100_000,
    currency: "mxn",
    fx_rate: "18.00000000",
    fx_date: "2026-12-22",
    fx_source: "ecb",
    local_cents: 1_800_000,
    fee_min_bps: 500,
    fee_max_bps: 500,
    fee_bps: 500,
    terms_version: CREDIT_TERMS_VERSION,
    status: "pending",
    signed_by_email: "owner@example.com",
    signed_at: "2026-12-22T18:00:00Z",
    decided_at: null,
    decision_note: null,
    ended_at: null,
    end_note: null,
    accepted_at: null,
    accepted_by_email: null,
    raises_from_usd_cents: 0,
    ...over,
  };
}

function deps(over: Partial<RequestDeps> = {}): RequestDeps & { inserted: NewLine[] } {
  const inserted: NewLine[] = [];
  return {
    byRequestId: () => Promise.resolve(null),
    isOwner: true,
    contractSigned: true,
    currency: "MXN",
    pending: () => Promise.resolve(null),
    approvedLines: () => Promise.resolve([]),
    rate: () => Promise.resolve({ ok: true, quote: "MXN", rate: "18.00000000", rate_date: "2026-12-22", source: "ecb" }),
    takeSlot: () => Promise.resolve({ status: "allowed" }),
    giveBackSlot: () => Promise.resolve(),
    insert: (r) => {
      inserted.push(r);
      return Promise.resolve(row({ ...r, id: "44444444-4444-4444-8444-444444444444" }));
    },
    terms: { version: SPECIAL_TERMS_VERSION, sha256: "a".repeat(64) },
    fee: { min_bps: 500, max_bps: 500, fee_bps: 500 },
    signer: { id: OWNER, email: "owner@example.com" },
    from: { ip: "203.0.113.7", user_agent: "probe/1.0" },
    livemode: false,
    inserted,
    ...over,
  };
}

// ── The default ────────────────────────────────────────────────────────────

Deno.test("kind: a body that names none means standard; an unknown one is refused", () => {
  assertEquals([parseCapacityKind(undefined), parseCapacityKind(null)], ["standard", "standard"]);
  assertEquals([parseCapacityKind("standard"), parseCapacityKind("special")], ["standard", "special"]);
  assertEquals(["Special", "", "loan", 1, true, {}, []].map(parseCapacityKind), [null, null, null, null, null, null, null]);
});

Deno.test("kind: a stored row without the column, or with anything but special, is standard", () => {
  assertEquals([capacityKindOf({}), capacityKindOf({ kind: null }), capacityKindOf({ kind: "standard" }), capacityKindOf({ kind: "x" })],
    ["standard", "standard", "standard", "standard"]);
  assertEquals(capacityKindOf({ kind: "special" }), "special");
});

Deno.test("kind: each capacity accepts its own terms", () => {
  assertEquals([termsVersionOf("standard"), termsVersionOf("special")], [CREDIT_TERMS_VERSION, SPECIAL_TERMS_VERSION]);
  assertEquals((CREDIT_TERMS_VERSION as string) === (SPECIAL_TERMS_VERSION as string), false);
});

// ── kind_mismatch is a 409 ─────────────────────────────────────────────────

Deno.test("kind_mismatch: 409, not retryable, with the row's own kind", async () => {
  assertEquals(CREDIT_LINE_ERRORS.kind_mismatch, { status: 409, retryable: false });
  const res = creditLineError("kind_mismatch", KIND_MISMATCH, { kind: "special" });
  assertEquals(res.status, 409);
  assertEquals(await res.json(), { ok: false, code: "kind_mismatch", error: KIND_MISMATCH, retryable: false, kind: "special" });
});

// ── The request ────────────────────────────────────────────────────────────

Deno.test("parse: no kind parses exactly as before; special is carried; an unknown kind is bad_request", () => {
  const body = { request_id: REQ, usd_cents: 100_000, terms_version: "balance-2026-12" };
  assertEquals(parseCreditLineRequest(body), { request_id: REQ, usd_cents: 100_000, terms_version: "balance-2026-12" });
  assertEquals(parseCreditLineRequest({ ...body, kind: "standard" }), { request_id: REQ, usd_cents: 100_000, terms_version: "balance-2026-12" });
  assertEquals(parseCreditLineRequest({ ...body, kind: "special" }), { request_id: REQ, usd_cents: 100_000, terms_version: "balance-2026-12", kind: "special" });
  const bad = parseCreditLineRequest({ ...body, kind: "both" });
  assertEquals("code" in bad && bad.code, "bad_request");
});

Deno.test("request: a special request stores a special row; a standard one names no kind", async () => {
  const special = deps();
  const s = await requestCreditLine(special, { request_id: REQ, usd_cents: 100_000, terms_version: SPECIAL_TERMS_VERSION, kind: "special" });
  assertEquals([s.ok, special.inserted[0].kind, special.inserted[0].terms_version], [true, "special", SPECIAL_TERMS_VERSION]);

  const standard = deps({ terms: { version: CREDIT_TERMS_VERSION, sha256: "a".repeat(64) } });
  const t = await requestCreditLine(standard, { request_id: REQ, usd_cents: 100_000, terms_version: CREDIT_TERMS_VERSION });
  assertEquals([t.ok, "kind" in standard.inserted[0]], [true, false]);
});

Deno.test("request: a request_id stored under the other kind is kind_mismatch, and nothing is written", async () => {
  // Stored standard, asked again as special.
  const a = deps({ byRequestId: () => Promise.resolve(row()) });
  const ra = await requestCreditLine(a, { request_id: REQ, usd_cents: 100_000, terms_version: SPECIAL_TERMS_VERSION, kind: "special" });
  assertEquals(ra.ok ? "ok" : [ra.code, ra.extra?.kind], ["kind_mismatch", "standard"]);
  assertEquals(a.inserted.length, 0);
  // Stored special, asked again with no kind (standard).
  const b = deps({ byRequestId: () => Promise.resolve(row({ kind: "special" })) });
  const rb = await requestCreditLine(b, { request_id: REQ, usd_cents: 100_000, terms_version: CREDIT_TERMS_VERSION });
  assertEquals(rb.ok ? "ok" : [rb.code, rb.extra?.kind], ["kind_mismatch", "special"]);
  assertEquals(b.inserted.length, 0);
  // The same kind is still the replay it always was.
  const c = deps({ byRequestId: () => Promise.resolve(row({ kind: "special" })) });
  const rc = await requestCreditLine(c, { request_id: REQ, usd_cents: 100_000, terms_version: SPECIAL_TERMS_VERSION, kind: "special" });
  assertEquals(rc.ok && rc.replay, true);
});

Deno.test("request: a lost insert race re-read under the other kind is kind_mismatch", async () => {
  let reads = 0;
  const d = deps({ byRequestId: () => Promise.resolve(reads++ === 0 ? null : row()), insert: () => Promise.resolve("replay") });
  const r = await requestCreditLine(d, { request_id: REQ, usd_cents: 100_000, terms_version: SPECIAL_TERMS_VERSION, kind: "special" });
  assertEquals(r.ok ? "ok" : r.code, "kind_mismatch");
});

// ── The view ───────────────────────────────────────────────────────────────

Deno.test("view: each line carries its capacity_kind beside the older kind", () => {
  const [a, b] = lineViews([row({ id: "a" }), row({ id: "b", kind: "special" })], "MXN", new Map());
  assertEquals([a.kind, a.capacity_kind, b.kind, b.capacity_kind], ["signed", "standard", "signed", "special"]);
});

// ── The reads and writes filter by kind ────────────────────────────────────

/** A client that records the filters of each place_credit_lines query. */
function recorder(answers: { read?: Record<string, unknown> | null; rows?: Record<string, unknown>[] }) {
  const queries: { op: string; filters: string[] }[] = [];
  const client = {
    from: (table: string) => {
      if (table !== "place_credit_lines") throw new Error(`unexpected table ${table}`);
      const q = { op: "select", filters: [] as string[] };
      queries.push(q);
      const chain: Record<string, unknown> = {};
      for (const m of ["select", "in", "limit", "order", "lte"]) chain[m] = () => chain;
      chain.update = () => (q.op = "update", chain);
      chain.eq = (c: string, v: unknown) => (q.filters.push(`${c}=${v}`), chain);
      chain.is = () => chain;
      chain.maybeSingle = () => Promise.resolve({ data: answers.read ?? null, error: null });
      chain.then = (ok: (v: unknown) => unknown, no: (e: unknown) => unknown) =>
        Promise.resolve({ data: answers.rows ?? [], error: null }).then(ok, no);
      return chain;
    },
  } as unknown as SupabaseClient;
  return { client, queries };
}

Deno.test("reads: the page's lines and a withdrawal keep to one kind, standard unless asked", async () => {
  const a = recorder({});
  await readPlaceLines(a.client, PLACE, false);
  await readPlaceLines(a.client, PLACE, false, "special");
  assertEquals(a.queries.map((q) => q.filters.filter((f) => f.startsWith("kind="))), [["kind=standard"], ["kind=special"]]);

  const b = recorder({});
  await withdrawCreditLine(b.client, "l", PLACE, OWNER);
  await withdrawCreditLine(b.client, "l", PLACE, OWNER, "special");
  assertEquals(b.queries.map((q) => [q.op, ...q.filters.filter((f) => f.startsWith("kind="))]), [["update", "kind=standard"], ["update", "kind=special"]]);
});

Deno.test("seen: a line of the other kind is kind_mismatch and nothing is stamped; its own kind stamps that kind only", async () => {
  const special = { status: "approved", decided_at: "2026-12-22T00:00:00Z", kind: "special" };
  const a = recorder({ read: special });
  assertEquals(await markDecisionsSeen(a.client, PLACE, false, "l"), { ok: false, code: "kind_mismatch", kind: "special" });
  assertEquals(a.queries.map((q) => q.op), ["select"]);

  const b = recorder({ read: special, rows: [{ id: "l" }] });
  assertEquals(await markDecisionsSeen(b.client, PLACE, false, "l", "special"), { ok: true, marked: 1 });
  assertEquals(b.queries.map((q) => q.op), ["select", "update"]);
  assertEquals(b.queries[1].filters.includes("kind=special"), true);

  // A row read without the column is standard, as every row was.
  const c = recorder({ read: { status: "approved", decided_at: "2026-12-22T00:00:00Z" }, rows: [] });
  assertEquals(await markDecisionsSeen(c.client, PLACE, false, "l"), { ok: true, marked: 0 });
  assertEquals(c.queries[1].filters.includes("kind=standard"), true);
});

// ── Going live: each kind by itself, and no voucher switch for special ─────

const ENV = (name: string) => ({ PAYMENTS_STRIPE_MODE: "test", STRIPE_MODE: "test" } as Record<string, string>)[name];

function world(lines: Record<string, unknown>[]) {
  const accepted: string[] = [];
  const switches: Record<string, unknown>[] = [];
  const client = {
    rpc: (fn: string, args: Record<string, unknown>) => {
      if (fn !== "place_credit_line_accept") throw new Error(`unexpected rpc ${fn}`);
      accepted.push(String(args.p_line_id));
      return Promise.resolve({ data: { ok: true, replay: false }, error: null });
    },
    from: (table: string) => {
      const data = () => {
        switch (table) {
          case "place_credit_lines": return lines;
          case "places": return { id: PLACE, currency: "MXN" };
          case "credit_account_terms": return { version: LOYALTY_CARDS_TERMS_VERSION, text: "t", sha256: "a".repeat(64) };
          case "loyalty_cards_contracts": return { signed_at: "2026-12-18T00:00:00Z", terms_version: LOYALTY_CARDS_TERMS_VERSION };
          case "place_payment_accounts": return { place_id: PLACE, charges_enabled: true, livemode: false };
          case "place_settings": return [{ place_id: PLACE }];
        }
        throw new Error(`unexpected table ${table}`);
      };
      const chain: Record<string, unknown> = {};
      for (const m of ["select", "in", "limit", "order", "eq", "is"]) chain[m] = () => chain;
      chain.update = (p: Record<string, unknown>) => (switches.push(p), chain);
      chain.maybeSingle = () => Promise.resolve({ data: data(), error: null });
      chain.single = chain.maybeSingle;
      chain.then = (ok: (v: unknown) => unknown, no: (e: unknown) => unknown) => Promise.resolve({ data: data(), error: null }).then(ok, no);
      return chain;
    },
  } as unknown as SupabaseClient;
  return { client, accepted, switches };
}

const waiting = (id: string, kind?: string) => ({
  id, place_id: PLACE, livemode: false, usd_cents: 100_000, raises_from_usd_cents: 0, currency: "mxn", fx_source: "ecb", local_cents: 1,
  status: "approved", terms_version: kind === "special" ? SPECIAL_TERMS_VERSION : CREDIT_TERMS_VERSION, signed_by: OWNER,
  signed_by_email: "owner@example.com", request_ip: null, request_user_agent: null, ...(kind ? { kind } : {}),
});
const RATE = { ok: true as const, quote: "MXN", rate: "18.00000000", rate_date: "2026-12-22", source: "ecb" as const };
const vouchers = (switches: Record<string, unknown>[]) => switches.filter((s) => "voucher_200" in s).length;

Deno.test("live: a decision puts only its own kind live", async () => {
  const lines = [waiting("standard-line"), waiting("special-line", "special")];
  const a = world(lines);
  assertEquals(await putApprovedLimitLive(a.client, PLACE, { env: ENV, rate: () => Promise.resolve(RATE), kind: "special" }), true);
  assertEquals(a.accepted, ["special-line"]);
  const b = world(lines);
  assertEquals(await putApprovedLimitLive(b.client, PLACE, { env: ENV, rate: () => Promise.resolve(RATE), kind: "standard" }), true);
  assertEquals(b.accepted, ["standard-line"]);
});

Deno.test("live: asked with no kind (Stripe's webhook, the page), each kind's waiting line goes live", async () => {
  const w = world([waiting("standard-line"), waiting("special-line", "special")]);
  assertEquals(await putApprovedLimitLive(w.client, PLACE, { env: ENV, rate: () => Promise.resolve(RATE) }), true);
  assertEquals(w.accepted, ["standard-line", "special-line"]);
});

Deno.test("live: a first special line stores Pay Bill on and never a voucher switch; a first standard one stores Small on", async () => {
  const s = world([waiting("special-line", "special")]);
  await putApprovedLimitLive(s.client, PLACE, { env: ENV, rate: () => Promise.resolve(RATE) });
  assertEquals([s.switches.some((x) => x.cash_payments === true && x.pay_cards === true), vouchers(s.switches)], [true, 0]);
  const t = world([waiting("standard-line")]);
  await putApprovedLimitLive(t.client, PLACE, { env: ENV, rate: () => Promise.resolve(RATE) });
  assertEquals(vouchers(t.switches), 1);
});

// ── The flag: a place asks for Future Sales capacity only when it is on ─────────

/** app_config as flags.ts reads it, counting the reads. */
function flagged(flags: unknown, error: { message: string } | null = null) {
  const state = { reads: 0 };
  const client = {
    from: (table: string) => {
      if (table !== "app_config") throw new Error(`unexpected table ${table}`);
      state.reads++;
      return { select: () => ({ eq: () => ({ maybeSingle: () => Promise.resolve({ data: error ? null : { feature_flags: flags }, error }) }) }) };
    },
  } as unknown as SupabaseClient;
  return { client, state };
}

Deno.test("flag: off, missing or unread, a special request is 404 not_available; on, it goes through", async () => {
  const special = { request_id: REQ, usd_cents: 100_000, terms_version: SPECIAL_TERMS_VERSION, kind: "special" as const };
  const originalError = console.error;
  console.error = () => {};
  try {
    for (const w of [flagged({}), flagged({ special_vouchers: false }), flagged({ special_vouchers: "true" }), flagged(null, { message: "boom" })]) {
      const res = await specialRequestOff(w.client, special);
      assertEquals([res?.status, await res?.json()], [404, SPECIAL_OFF]);
    }
  } finally {
    console.error = originalError;
  }
  assertEquals(SPECIAL_OFF.code, "not_available");
  assertEquals(await specialRequestOff(flagged({ special_vouchers: true }).client, special), null);
});

Deno.test("flag: a standard request never reads it, whatever it says", async () => {
  const standard = { request_id: REQ, usd_cents: 100_000, terms_version: CREDIT_TERMS_VERSION };
  for (const w of [flagged({}), flagged({ special_vouchers: true })]) {
    assertEquals(await specialRequestOff(w.client, standard), null);
    assertEquals(w.state.reads, 0);
  }
});
