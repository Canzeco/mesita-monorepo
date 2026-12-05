import { assertEquals } from "jsr:@std/assert@1";
import { type NewLine, type RequestDeps, requestCreditLine } from "./credit-line-request.ts";
import { chainLevels, CREDIT_LINE_ERRORS, type CreditLineRow, lineViews, parseCreditLineRequest } from "./credit-lines.ts";

const REQ = "11111111-1111-4111-8111-111111111111";

function row(over: Partial<CreditLineRow> = {}): CreditLineRow {
  return {
    id: "22222222-2222-4222-8222-222222222222",
    place_id: "33333333-3333-4333-8333-333333333333",
    livemode: false,
    request_id: REQ,
    usd_cents: 100_000,
    currency: "MXN",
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
    ...over,
  };
}

function deps(over: Partial<RequestDeps> = {}): RequestDeps & { inserted: NewLine[] } {
  const inserted: NewLine[] = [];
  return {
    byRequestId: () => Promise.resolve(null),
    isOwner: true,
    stripeCharging: true,
    contractSigned: true,
    currency: "MXN",
    pending: () => Promise.resolve(null),
    rate: () => Promise.resolve({ ok: true, quote: "MXN", rate: "18.00000000", rate_date: "2026-12-02", source: "ecb" }),
    insert: (r) => {
      inserted.push(r);
      return Promise.resolve(row({ ...r, fx_rate: r.fx_rate, id: "44444444-4444-4444-8444-444444444444" }));
    },
    terms: { version: "credit-2026-12", sha256: "a".repeat(64) },
    fee: { min_bps: 200, max_bps: 1000, fee_bps: 500 },
    signer: { id: "55555555-5555-4555-8555-555555555555", email: "owner@example.com" },
    livemode: false,
    inserted,
    ...over,
  };
}

const ask = { request_id: REQ, usd_cents: 100_000, fx_date: "2026-12-02" };

Deno.test("request: a signed request freezes the rate, date, source, local amount, fee range and terms", async () => {
  const d = deps();
  const r = await requestCreditLine(d, ask);
  assertEquals(r.ok && r.replay, false);
  assertEquals(d.inserted[0], {
    request_id: REQ, livemode: false, usd_cents: 100_000, currency: "MXN",
    fx_rate: "18.00000000", fx_date: "2026-12-02", fx_source: "ecb", local_cents: 1_800_000,
    fee_min_bps: 200, fee_max_bps: 1000, fee_bps: 500,
    terms_version: "credit-2026-12", text_sha256: "a".repeat(64), status: "pending",
    signed_by: "55555555-5555-4555-8555-555555555555", signed_by_email: "owner@example.com",
  });
});

Deno.test("request: guards answer their codes, in order", async () => {
  const code = async (d: RequestDeps, a = ask) => {
    const r = await requestCreditLine(d, a);
    return r.ok ? "ok" : r.code;
  };
  assertEquals(await code(deps({ isOwner: false })), "not_owner");
  assertEquals(await code(deps({ stripeCharging: false })), "stripe_not_charging");
  assertEquals(await code(deps({ isOwner: false, stripeCharging: false })), "not_owner", "owner is checked before Stripe");
  // MESITA-5577: the Credit Account, after Stripe and before every later guard.
  assertEquals(await code(deps({ contractSigned: false })), "needs_contract");
  assertEquals(await code(deps({ isOwner: false, contractSigned: false })), "not_owner", "owner is checked before the Credit Account");
  assertEquals(await code(deps({ stripeCharging: false, contractSigned: false })), "stripe_not_charging", "Stripe is checked before the Credit Account");
  assertEquals(await code(deps({ contractSigned: false }), { ...ask, usd_cents: 500_000 }), "needs_contract", "the Credit Account is checked before the catalog");
  assertEquals(await code(deps({ contractSigned: false, currency: "COP" })), "needs_contract", "and before the currency");
  assertEquals(await code(deps({ contractSigned: false, pending: () => Promise.resolve(row()) })), "needs_contract", "and before the pending request");
  assertEquals(await code(deps(), { ...ask, usd_cents: 500_000 }), "amount_not_in_catalog");
  assertEquals(await code(deps({ currency: "COP" })), "currency_unsupported");
  assertEquals(await code(deps({ pending: () => Promise.resolve(row()) })), "pending_exists");
  assertEquals(await code(deps({ rate: () => Promise.resolve({ ok: false, code: "fx_unavailable", status: 503, error: "x", retry_after_s: 300 }) })), "fx_unavailable");
  assertEquals(await code(deps({ rate: () => Promise.resolve({ ok: false, code: "fx_stale", status: 503, error: "x" }) })), "fx_stale");
  assertEquals(await code(deps({ insert: () => Promise.resolve("pending_exists") })), "pending_exists", "two taps at once: the index lets one through");
});

Deno.test("request: Stripe charging and no current signature is needs_contract, 409, nothing read or stored after it", async () => {
  let later = 0;
  const d = deps({
    contractSigned: false,
    pending: () => (later++, Promise.resolve(null)),
    rate: () => (later++, Promise.resolve({ ok: true, quote: "MXN", rate: "18.00000000", rate_date: "2026-12-02", source: "ecb" })),
  });
  const r = await requestCreditLine(d, ask);
  assertEquals(r, { ok: false, code: "needs_contract", error: "Sign the Credit Account first" });
  assertEquals([later, d.inserted.length], [0, 0]);
  assertEquals(CREDIT_LINE_ERRORS.needs_contract, { status: 409, retryable: false });
});

Deno.test("request: a rate date different from the preview is rate_changed with the new rate, nothing stored", async () => {
  const d = deps({ rate: () => Promise.resolve({ ok: true, quote: "MXN", rate: "18.50000000", rate_date: "2026-12-03", source: "ecb" }) });
  const r = await requestCreditLine(d, ask);
  assertEquals(r.ok ? null : [r.code, r.extra], ["rate_changed", { fx_rate: "18.5000", fx_date: "2026-12-03", local_cents: 1_850_000 }]);
  assertEquals(d.inserted.length, 0);
});

Deno.test("request: a replay returns the stored line; a changed payload is request_id_conflict; replay runs before every guard", async () => {
  const stored = row();
  const replay = await requestCreditLine(deps({ byRequestId: () => Promise.resolve(stored), isOwner: false, stripeCharging: false, contractSigned: false }), ask);
  assertEquals(replay, { ok: true, replay: true, line: stored });
  const conflict = await requestCreditLine(deps({ byRequestId: () => Promise.resolve(stored) }), { ...ask, usd_cents: 1_000_000 });
  assertEquals(conflict.ok ? null : conflict.code, "request_id_conflict");
});

Deno.test("request: USD places sign at the identity rate even without a preview date", async () => {
  const d = deps({
    currency: "USD",
    rate: () => Promise.resolve({ ok: true, quote: "USD", rate: "1.00000000", rate_date: "2026-12-02", source: "identity" }),
  });
  const r = await requestCreditLine(d, { ...ask, fx_date: null, usd_cents: 1_000_000 });
  assertEquals(r.ok, true);
  assertEquals([d.inserted[0].fx_source, d.inserted[0].local_cents], ["identity", 1_000_000]);
});

Deno.test("request body: request_id uuid, integer usd_cents, optional fx_date", () => {
  assertEquals(parseCreditLineRequest({ request_id: "x", usd_cents: 100_000 }), { code: "bad_request", error: "request_id must be a uuid" });
  assertEquals("code" in (parseCreditLineRequest({ request_id: REQ, usd_cents: "100000" }) as object), true);
  assertEquals(parseCreditLineRequest({ request_id: REQ, usd_cents: 100_000 }), { request_id: REQ, usd_cents: 100_000, fx_date: null });
});

Deno.test("chain: lines fill oldest first, redemption empties the newest first (Docs worked example)", () => {
  assertEquals(chainLevels([1_000_000, 1_800_000], 1_500_000), [1_000_000, 500_000]);
  assertEquals(chainLevels([1_000_000, 1_800_000], 0), [0, 0]);
  assertEquals(chainLevels([1_000_000, 1_800_000], 1_000_000), [1_000_000, 0], "exactly full: the next line is untouched");
  assertEquals(chainLevels([1_000_000, 1_800_000], 3_000_000), [1_000_000, 1_800_000], "over the limit: every line full");
  assertEquals(chainLevels([1_000_000], -5), [0]);
});

Deno.test("chain: only live lines in the place's currency are in the chain, in signed order", () => {
  const views = lineViews([
    row({ id: "b", status: "approved", decided_at: "x", signed_at: "2026-12-02T00:00:00Z", local_cents: 1_800_000 }),
    row({ id: "a", status: "approved", decided_at: "x", signed_at: "2026-12-01T00:00:00Z", local_cents: 1_000_000, fx_source: "legacy", usd_cents: null, fx_rate: null, fx_date: null }),
    row({ id: "c", status: "rejected", decided_at: "x", signed_at: "2026-12-03T00:00:00Z" }),
    row({ id: "d", status: "approved", decided_at: "x", ended_at: "y", end_note: "z", signed_at: "2026-11-01T00:00:00Z" }),
  ], "mxn", 1_500_000);
  assertEquals(views.map((v) => [v.id, v.state, v.kind, v.seq, v.used_cents, v.remaining_cents]), [
    ["d", "ended", "signed", null, 0, 0],
    ["a", "live", "legacy", 1, 1_000_000, 0],
    ["b", "live", "signed", 2, 500_000, 1_300_000],
    ["c", "rejected", "signed", null, 0, 0],
  ]);
  assertEquals(views[2].fx_rate, "18.0000");
});

Deno.test("fee inputs: 0 ≤ min ≤ current ≤ max ≤ 20 %, absent keeps the saved one", async () => {
  const { readFeeInput } = await import("./credit-lines.ts");
  const saved = { min_bps: 200, max_bps: 1000, fee_bps: 500 };
  assertEquals(readFeeInput({}, saved), { ok: true, fee: saved, changed: false });
  assertEquals(readFeeInput({ voucher_fee_bps: 700 }, saved), { ok: true, fee: { ...saved, fee_bps: 700 }, changed: true });
  const code = (b: Record<string, unknown>) => {
    const r = readFeeInput(b, saved);
    return r.ok ? "ok" : `${r.code}:${r.field}`;
  };
  assertEquals(code({ voucher_fee_bps: 1100 }), "out_of_range:voucher_fee_bps");
  assertEquals(code({ voucher_fee_bps: 100 }), "out_of_range:voucher_fee_bps");
  assertEquals(code({ voucher_fee_max_bps: 2100 }), "out_of_range:voucher_fee_max_bps");
  assertEquals(code({ voucher_fee_min_bps: -1 }), "out_of_range:voucher_fee_min_bps");
  assertEquals(code({ voucher_fee_min_bps: 600 }), "out_of_range:voucher_fee_bps", "min above current");
  assertEquals(code({ voucher_fee_bps: 5.5 }), "out_of_range:voucher_fee_bps");
  assertEquals(code({ voucher_fee_min_bps: 0, voucher_fee_bps: 0, voucher_fee_max_bps: 2000 }), "ok");
});
