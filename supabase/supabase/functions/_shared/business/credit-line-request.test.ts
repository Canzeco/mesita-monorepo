import { assertEquals } from "jsr:@std/assert@1";
import { type NewLine, type RequestDeps, requestCreditLine } from "./credit-line-request.ts";
import { CREDIT_LINE_ERRORS, CREDIT_TERMS_VERSION, type CreditLineRow } from "./credit-lines.ts";
import { type LimitLine, liveLimit, markCatalogOptions, sizeOpening } from "./credit-lines-catalog.ts";
import { lineViews } from "./credit-lines-views.ts";
import { parseCreditLineRequest } from "./credit-lines-parse.ts";

const REQ = "11111111-1111-4111-8111-111111111111";


function row(over: Partial<CreditLineRow> = {}): CreditLineRow {
  return {
    id: "22222222-2222-4222-8222-222222222222",
    place_id: "33333333-3333-4333-8333-333333333333",
    livemode: false,
    request_id: REQ,
    usd_cents: 100_000,
    currency: "mxn",
    fx_rate: "18.00000000",
    fx_date: "2026-12-02",
    fx_source: "ecb",
    local_cents: 1_800_000,
    fee_min_bps: 200,
    fee_max_bps: 1000,
    fee_bps: 500,
    terms_version: "credit-2026-12",
    status: "pending",
    signed_by_email: "owner@example.com",
    signed_at: "2026-12-02T18:00:00Z",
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
    rate: () => Promise.resolve({ ok: true, quote: "MXN", rate: "18.00000000", rate_date: "2026-12-02", source: "ecb" }),
    takeSlot: () => Promise.resolve({ status: "allowed" }),
    giveBackSlot: () => Promise.resolve(),
    insert: (r) => {
      inserted.push(r);
      return Promise.resolve(row({ ...r, id: "44444444-4444-4444-8444-444444444444" }));
    },
    terms: { version: CREDIT_TERMS_VERSION, sha256: "a".repeat(64) },
    fee: { min_bps: 200, max_bps: 1000, fee_bps: 500 },
    signer: { id: "55555555-5555-4555-8555-555555555555", email: "owner@example.com" },
    from: { ip: "203.0.113.7", user_agent: "probe/1.0" },
    livemode: false,
    inserted,
    ...over,
  };
}

const ask = { request_id: REQ, usd_cents: 100_000, terms_version: CREDIT_TERMS_VERSION as string | null };
const code = async (d: RequestDeps, a = ask) => {
  const r = await requestCreditLine(d, a);
  return r.ok ? "ok" : r.code;
};
/** A limit live today at `usd`, its row worth `local` cents. */
const live = (usd: number | null, local: number, over: Partial<LimitLine> = {}): LimitLine => ({
  usd_cents: usd, local_cents: local, status: "approved", fx_source: usd === null ? "manual" : "ecb", accepted_at: "2026-12-10T00:00:00Z", ended_at: null, ...over,
});

Deno.test("request: a first request stores its size, from zero, with who asked and from where", async () => {
  const d = deps();
  const r = await requestCreditLine(d, ask);
  assertEquals(r.ok && r.replay, false);
  assertEquals(d.inserted[0], {
    request_id: REQ, livemode: false, usd_cents: 100_000, raises_from_usd_cents: 0, currency: "mxn",
    fx_rate: "18.00000000", fx_date: "2026-12-02", fx_source: "ecb", local_cents: 1_800_000,
    fee_min_bps: 200, fee_max_bps: 1000, fee_bps: 500,
    terms_version: CREDIT_TERMS_VERSION, text_sha256: "a".repeat(64), status: "pending",
    signed_by: "55555555-5555-4555-8555-555555555555", signed_by_email: "owner@example.com",
    request_ip: "203.0.113.7", request_user_agent: "probe/1.0",
  });
});

Deno.test("request: a higher limit names the new total and stores only the increase (MESITA-7407)", async () => {
  const d = deps({ approvedLines: () => Promise.resolve([live(100_000, 1_700_000)]) });
  assertEquals(await code(d, { ...ask, usd_cents: 1_000_000 }), "ok");
  // US$9,000 at 18, not US$10,000: the US$1,000 already live keeps its rate.
  assertEquals([d.inserted[0].usd_cents, d.inserted[0].raises_from_usd_cents, d.inserted[0].local_cents], [1_000_000, 100_000, 16_200_000]);
});

Deno.test("request: guards answer their codes, in order, and store nothing", async () => {
  const no = async (over: Partial<RequestDeps>, a = ask) => {
    const d = deps(over);
    const c = await code(d, a);
    assertEquals(d.inserted.length, 0);
    return c;
  };
  assertEquals(await no({ isOwner: false, contractSigned: false }), "not_owner");
  assertEquals(await no({ contractSigned: false, currency: "ARS" }), "needs_contract");
  assertEquals(await no({}, { ...ask, usd_cents: 200_000 }), "amount_not_in_catalog");
  assertEquals(await no({}, { ...ask, usd_cents: 10_000_000 }), "size_locked");
  assertEquals(await no({ approvedLines: () => Promise.resolve([live(1_000_000, 18_000_000)]) }, { ...ask, usd_cents: 1_000_000 }), "limit_not_higher");
  assertEquals(await no({ approvedLines: () => Promise.resolve([live(1_000_000, 18_000_000)]) }), "limit_not_higher", "never smaller");
  assertEquals(await no({ currency: "VES", pending: () => Promise.resolve(row()) }), "currency_unsupported");
  assertEquals(await no({ pending: () => Promise.resolve(row()) }, { ...ask, terms_version: null }), "pending_exists");
  assertEquals(await no({ pending: () => Promise.resolve(row({ status: "approved" })) }), "approved_waiting");
  assertEquals(await no({}, { ...ask, terms_version: "credit-2026-12-2" }), "terms_changed");
  assertEquals(await no({}, { ...ask, terms_version: null }), "terms_changed");
  assertEquals(await no({ rate: () => Promise.resolve({ ok: false, code: "fx_unavailable", status: 503, error: "x", retry_after_s: 300 }) }), "fx_unavailable");
  assertEquals([CREDIT_LINE_ERRORS.limit_not_higher.status, CREDIT_LINE_ERRORS.size_locked.status, CREDIT_LINE_ERRORS.approved_waiting.status], [409, 409, 409]);
});

Deno.test("request: a replay answers the stored row before every guard; another amount is request_id_conflict", async () => {
  const stored = row({ status: "approved", accepted_at: "2026-12-10T00:00:00Z", terms_version: "credit-2026-12-2" });
  const d = deps({ byRequestId: () => Promise.resolve(stored), isOwner: false, contractSigned: false });
  const again = await requestCreditLine(d, { ...ask, terms_version: null });
  assertEquals(again.ok ? [again.replay, again.line.id] : again.code, [true, stored.id]);
  assertEquals(await code(d, { ...ask, usd_cents: 1_000_000 }), "request_id_conflict");
  assertEquals(d.inserted.length, 0);
});

Deno.test("request: an insert the unique index refuses for its request_id re-reads the stored row and answers by what it holds", async () => {
  for (const [usd, want] of [[100_000, "ok"], [1_000_000, "request_id_conflict"]] as const) {
    let reads = 0;
    const d = deps({ byRequestId: () => Promise.resolve(reads++ === 0 ? null : row({ usd_cents: usd })), insert: () => Promise.resolve("replay") });
    assertEquals(await code(d), want);
  }
});

Deno.test("request: a USD place asks at the identity rate", async () => {
  const d = deps({ currency: "USD", rate: () => Promise.resolve({ ok: true, quote: "USD", rate: "1", rate_date: "2026-12-02", source: "identity" }) });
  assertEquals([await code(d), d.inserted[0].local_cents, d.inserted[0].fx_source], ["ok", 100_000, "identity"]);
});

Deno.test("request body: request_id uuid, integer usd_cents, optional terms_version", () => {
  assertEquals(parseCreditLineRequest({ request_id: "x", usd_cents: 100_000 }), { code: "bad_request", error: "request_id must be a uuid" });
  assertEquals("code" in parseCreditLineRequest({ request_id: REQ, usd_cents: "100000" }), true);
  assertEquals(parseCreditLineRequest({ request_id: REQ, usd_cents: 100_000 }), { request_id: REQ, usd_cents: 100_000, terms_version: null });
  for (const bad of [7, "", "x".repeat(65)]) {
    assertEquals("code" in parseCreditLineRequest({ request_id: REQ, usd_cents: 100_000, terms_version: bad }), true);
  }
});

Deno.test("sizes: open above the live limit only, US$100,000 only from US$10,000 (MESITA-7407)", () => {
  const open = (lines: LimitLine[]) => [100_000, 1_000_000, 10_000_000].filter((usd) => sizeOpening(lines, usd).open);
  assertEquals(open([]), [100_000, 1_000_000]);
  assertEquals(open([live(100_000, 1)]), [1_000_000]);
  assertEquals(open([live(100_000, 1), live(1_000_000, 1)]), [10_000_000]);
  assertEquals(open([live(10_000_000, 1)]), []);
  // Waiting for Stripe, granted or of a terminated account: no size held.
  assertEquals(open([live(1_000_000, 1, { accepted_at: null })]), [100_000, 1_000_000]);
  assertEquals(open([live(null, 500_000)]), [100_000, 1_000_000]);
  assertEquals(open([live(1_000_000, 1, { ended_at: "2026-12-12T00:00:00Z" })]), [100_000, 1_000_000]);
  assertEquals(liveLimit([live(100_000, 1_700_000), live(null, 500_000)]), { usd_cents: 100_000, local_cents: 2_200_000 });
});

Deno.test("sizes: each open size shows what the limit would become, by the request's own rule", () => {
  const options = [100_000, 1_000_000, 10_000_000].map((usd) => ({ usd_cents: usd, local_cents: usd * 18 }));
  const view = markCatalogOptions(options, [live(100_000, 1_700_000)], "18.00000000");
  assertEquals(view.map((o) => [o.open, o.closed_code, o.needs_usd_cents]), [[false, "held", null], [true, null, null], [false, "needs_smaller", 1_000_000]]);
  assertEquals(view[1].local_cents, 1_700_000 + 16_200_000);
  assertEquals(markCatalogOptions(options, null, "18.00000000").every((o) => !o.open && o.closed_code === "lines_unread"), true);
});

Deno.test("chain: only live lines in the place's currency are in the chain, in signed order, each with the use SQL read", () => {
  const views = lineViews([
    row({ id: "b", status: "approved", decided_at: "x", accepted_at: "x", signed_at: "2026-12-02T00:00:00Z", local_cents: 1_800_000 }),
    row({ id: "a", status: "approved", decided_at: "x", accepted_at: "x", signed_at: "2026-12-01T00:00:00Z", local_cents: 1_000_000, fx_source: "legacy", usd_cents: null, fx_rate: null, fx_date: null }),
    row({ id: "c", status: "rejected", decided_at: "x", signed_at: "2026-12-03T00:00:00Z" }),
    row({ id: "d", status: "approved", decided_at: "x", accepted_at: "x", ended_at: "y", end_note: "z", signed_at: "2026-11-01T00:00:00Z" }),
    // Approved, waiting for Stripe: not live, not in the chain.
    row({ id: "e", status: "approved", decided_at: "x", signed_at: "2026-12-04T00:00:00Z" }),
  ], "mxn", new Map([["a", 200_000], ["b", 500_000], ["d", 900_000], ["e", 100_000]]));
  assertEquals(views.map((v) => [v.id, v.state, v.kind, v.seq, v.used_cents, v.remaining_cents]), [
    ["d", "ended", "signed", null, 0, 0],
    ["a", "live", "legacy", 1, 200_000, 800_000],
    ["b", "live", "signed", 2, 500_000, 1_300_000],
    ["c", "rejected", "signed", null, 0, 0],
    ["e", "approved", "signed", null, 0, 0],
  ]);
  assertEquals(views[2].fx_rate, "18.0000");
});

// MESITA-5766: the monthly request limit is the last step before the write.
Deno.test("limit: a request past the month's number is request_limit with retry_at; nothing stored", async () => {
  const d = deps({ takeSlot: () => Promise.resolve({ status: "refused", retryAt: "2027-01-03T12:00:00Z" }) });
  const r = await requestCreditLine(d, ask);
  assertEquals(r.ok ? null : [r.code, r.extra], ["request_limit", { retry_at: "2027-01-03T12:00:00Z" }]);
  assertEquals(d.inserted.length, 0);
  assertEquals(CREDIT_LINE_ERRORS.request_limit, { status: 429, retryable: false });
});

Deno.test("limit: taken after every other guard, so a refused request spends no slot; a replay takes none", async () => {
  let taken = 0;
  const takeSlot = () => (taken++, Promise.resolve({ status: "allowed" as const }));
  // Each guard before it refuses with the slot untouched.
  for (const over of [
    { isOwner: false },
    { pending: () => Promise.resolve(row()) },
    { rate: () => Promise.resolve({ ok: false as const, code: "fx_stale" as const, status: 503, error: "x" }) },
  ] as Partial<RequestDeps>[]) {
    const r = await requestCreditLine(deps({ ...over, takeSlot }), ask);
    assertEquals(r.ok, false);
  }
  assertEquals((await requestCreditLine(deps({ takeSlot }), { ...ask, terms_version: null })).ok, false);
  assertEquals(taken, 0);
  // A replay of a stored request answers it with no slot taken.
  const stored = row();
  const replay = await requestCreditLine(deps({ takeSlot, byRequestId: () => Promise.resolve(stored) }), ask);
  assertEquals([replay.ok && replay.replay, taken], [true, 0]);
  // A new request in order takes exactly one.
  assertEquals((await requestCreditLine(deps({ takeSlot }), ask)).ok, true);
  assertEquals(taken, 1);
});

Deno.test("limit: a take that could not be asked throws and stores nothing", async () => {
  const d = deps({ takeSlot: () => Promise.resolve({ status: "failed", error: "limit_take: boom" }) });
  let threw = false;
  try {
    await requestCreditLine(d, ask);
  } catch {
    threw = true;
  }
  assertEquals([threw, d.inserted.length], [true, 0]);
});

// MESITA-5895: only a stored line keeps its slot.
Deno.test("limit: an insert that stores nothing gives the slot back; a stored line keeps it", async () => {
  const count = () => {
    let slots = 0;
    return {
      get slots() {
        return slots;
      },
      takeSlot: () => (slots++, Promise.resolve({ status: "allowed" as const })),
      giveBackSlot: () => (slots--, Promise.resolve()),
    };
  };
  const stored = count();
  assertEquals((await requestCreditLine(deps(stored), ask)).ok, true);
  assertEquals(stored.slots, 1);
  const pending = count();
  const p = await requestCreditLine(deps({ ...pending, insert: () => Promise.resolve("pending_exists") }), ask);
  assertEquals([p.ok ? null : p.code, pending.slots], ["pending_exists", 0]);
  // The same request_id won a race: the replay answers the stored line, with no slot.
  const winner = row();
  let reads = 0;
  const replay = count();
  const r = await requestCreditLine(deps({ ...replay, byRequestId: () => Promise.resolve(reads++ === 0 ? null : winner), insert: () => Promise.resolve("replay") }), ask);
  assertEquals([r, replay.slots], [{ ok: true, replay: true, line: winner }, 0]);
  const failed = count();
  let threw = false;
  try {
    await requestCreditLine(deps({ ...failed, insert: () => Promise.reject(new Error("place_credit_lines: boom")) }), ask);
  } catch {
    threw = true;
  }
  assertEquals([threw, failed.slots], [true, 0]);
});

Deno.test("limit: the refusal names the day a slot frees, in UTC", async () => {
  const { requestLimitSentence } = await import("./credit-line-request.ts");
  assertEquals(requestLimitSentence("2027-01-03T12:00:00Z"), "Your place has reached its limit of balance limit requests. You can ask again on 3 January 2027.");
  assertEquals(requestLimitSentence(null), "Your place has reached its limit of balance limit requests. You can ask again in a few days.");
  const d = deps({ takeSlot: () => Promise.resolve({ status: "refused", retryAt: "2027-01-03T23:30:00Z" }) });
  const r = await requestCreditLine(d, ask);
  assertEquals(r.ok ? null : r.error, "Your place has reached its limit of balance limit requests. You can ask again on 3 January 2027.");
});
