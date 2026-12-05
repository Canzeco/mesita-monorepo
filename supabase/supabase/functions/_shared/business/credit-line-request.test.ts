import { assertEquals } from "jsr:@std/assert@1";
import { type NewLine, type RequestDeps, requestCreditLine } from "./credit-line-request.ts";
import { CREDIT_LINE_ERRORS, CREDIT_TERMS_VERSION, type CreditLineRow, lineViews, parseCreditLineRequest } from "./credit-lines.ts";
import { checkQuestionnaire, type StoredQuestionnaire } from "./credit-questionnaire.ts";
import { ANSWERS } from "./credit-questionnaire.test.ts";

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
    terms: { version: CREDIT_TERMS_VERSION, sha256: "a".repeat(64) },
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
    terms_version: CREDIT_TERMS_VERSION, text_sha256: "a".repeat(64), status: "pending",
    signed_by: "55555555-5555-4555-8555-555555555555", signed_by_email: "owner@example.com",
    questionnaire: null,
  });
});

// ── MESITA-5637: the terms a request signs say oldest line first ──
// credit-2026-12 told places that redeemed credit frees their newest line
// first; the ledger frees the oldest (MESITA-5590). The stored text is never
// edited: a new version carries the corrected clause 4 and every request
// signs it from the bump on.

const MIGRATIONS = new URL("../../../migrations/", import.meta.url);
function seeded(file: string, version: string): string {
  const sql = Deno.readTextFileSync(new URL(file, MIGRATIONS));
  const open = `('${version}', $terms$`;
  const from = sql.indexOf(open);
  const to = sql.indexOf("$terms$)", from + open.length);
  if (from < 0 || to < 0) throw new Error(`${file} does not seed ${version}`);
  return sql.slice(from + open.length, to);
}
async function sha256(text: string): Promise<string> {
  const buf = await crypto.subtle.digest("SHA-256", new TextEncoder().encode(text));
  return [...new Uint8Array(buf)].map((b) => b.toString(16).padStart(2, "0")).join("");
}
const NEW_TERMS_MIGRATION = "20261218033700_credit_terms_oldest_line_first.sql";

Deno.test("terms: the version a request signs is seeded, and its clause 4 says redeemed credit frees the oldest line first", () => {
  assertEquals(CREDIT_TERMS_VERSION, "credit-2026-12-2");
  const text = seeded(NEW_TERMS_MIGRATION, CREDIT_TERMS_VERSION);
  assertEquals(
    text.split("\n\n").find((p) => p.startsWith("4. ")),
    "4. How lines fill. Your lines fill oldest first. Credit your guests redeem frees your oldest line first. This order applies to every line your place holds, including lines signed under earlier terms. When the credit your guests hold reaches the total of your lines, new sales pause until guests redeem or a new line is approved.",
  );
  assertEquals(text.includes("newest"), false);
  assertEquals(text.startsWith(`Mesita credit line terms (version ${CREDIT_TERMS_VERSION})\n`), true, "the text names its own version");
});

Deno.test("terms: credit-2026-12 stays as places signed it, byte for byte; the new version changes the title and clause 4 only", async () => {
  const signed = seeded("20261202060000_credit_lines.sql", "credit-2026-12");
  assertEquals(await sha256(signed), "2941f6ee3d65bcf964f104a2301856c3c950cb7e45ed8a0b7ebdff2156a6bc5a");
  const a = signed.split("\n\n"), b = seeded(NEW_TERMS_MIGRATION, CREDIT_TERMS_VERSION).split("\n\n");
  assertEquals(a.length, b.length);
  assertEquals(a.flatMap((p, i) => (p === b[i] ? [] : [i])), [0, 4], "the title and clause 4");
  assertEquals(a[4].includes("frees your newest line first"), true);
});

Deno.test("terms: the next request signs the current version whatever the place's earlier lines carry; a retry of one signed before replays what was signed then", async () => {
  // The request reads no earlier line's version: a place with a live line at
  // credit-2026-12 is not refused, and its new line carries the current text.
  const d = deps();
  const r = await requestCreditLine(d, ask);
  assertEquals(r.ok && r.replay, false);
  assertEquals([d.inserted.length, d.inserted[0].terms_version], [1, CREDIT_TERMS_VERSION]);
  const before = row({ terms_version: "credit-2026-12" });
  const again = deps({ byRequestId: () => Promise.resolve(before) });
  assertEquals(await requestCreditLine(again, ask), { ok: true, replay: true, line: before });
  assertEquals(again.inserted.length, 0, "nothing is signed again under the new text");
});

// ── MESITA-5598: the questionnaire's answers travel with the request ──

function answered(over: Record<string, unknown> = {}): StoredQuestionnaire {
  const r = checkQuestionnaire({ ...ANSWERS, ...over });
  if (!r.ok) throw new Error(`fixture: ${r.error}`);
  return r.questionnaire;
}

Deno.test("request: the answers are stored on the row with the signed terms", async () => {
  const d = deps();
  const r = await requestCreditLine(d, { ...ask, questionnaire: answered() });
  assertEquals(r.ok && r.replay, false);
  assertEquals(d.inserted[0].questionnaire, answered());
  assertEquals(d.inserted[0].questionnaire?.find((a) => a.key === "tax_id"), {
    key: "tax_id", label: "Tax ID (RFC)", value: "TOR150101AB1", display: "TOR150101AB1",
  });
});

Deno.test("request: a replayed request_id with the same answers is the stored line; other answers, or answers against none, is request_id_conflict", async () => {
  // As the row reads back from jsonb.
  const stored = row({ questionnaire: JSON.parse(JSON.stringify(answered())) });
  const send = (line: CreditLineRow, questionnaire: StoredQuestionnaire | null | undefined) =>
    requestCreditLine(deps({ byRequestId: () => Promise.resolve(line) }), { ...ask, questionnaire });
  assertEquals(await send(stored, answered()), { ok: true, replay: true, line: stored });
  const other = await send(stored, answered({ locations: 4 }));
  assertEquals(other.ok ? null : [other.code, other.error, other.extra], [
    "request_id_conflict", "This request was already sent with other answers", { line_id: stored.id, usd_cents: 100_000 },
  ]);
  const dropped = await send(stored, null);
  assertEquals(dropped.ok ? null : dropped.code, "request_id_conflict", "the stored request had answers, the replay none");
  const added = await send(row(), answered());
  assertEquals(added.ok ? null : added.code, "request_id_conflict", "the stored request had none, the replay answers");
  // A line stored before the column existed reads no questionnaire at all.
  assertEquals((await send(row(), undefined)).ok, true);
  assertEquals((await send(row({ questionnaire: null }), null)).ok, true);
  // The amount is still named first when both differ.
  const both = await requestCreditLine(deps({ byRequestId: () => Promise.resolve(stored) }), { ...ask, usd_cents: 1_000_000, questionnaire: answered({ locations: 4 }) });
  assertEquals(both.ok ? null : both.error, "This request was already sent for US$1,000");
});

Deno.test("request: two sends of one request_id at once: the unique index lets one through, the other answers by what the winner stored", async () => {
  // Both taps read no stored line, both insert; the loser's insert hits
  // place_credit_lines_place_request (23505 → "replay") and re-reads the winner.
  const racing = (winner: CreditLineRow) => {
    let reads = 0;
    return deps({
      byRequestId: () => Promise.resolve(reads++ === 0 ? null : winner),
      insert: () => Promise.resolve("replay"),
    });
  };
  const winner = row({ questionnaire: answered() });
  const same = await requestCreditLine(racing(winner), { ...ask, questionnaire: answered() });
  assertEquals(same, { ok: true, replay: true, line: winner }, "the same payload twice is one request");
  const differs = await requestCreditLine(racing(winner), { ...ask, questionnaire: answered({ average_bill: 900 }) });
  assertEquals(differs.ok ? null : [differs.code, differs.error, differs.extra], [
    "request_id_conflict", "This request was already sent with other answers", { line_id: winner.id },
  ]);
  const amount = await requestCreditLine(racing(row({ usd_cents: 1_000_000 })), ask);
  assertEquals(amount.ok ? null : [amount.code, amount.error], ["request_id_conflict", "This request was already sent for another amount"]);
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
  assertEquals(parseCreditLineRequest({ request_id: REQ, usd_cents: 100_000 }), { request_id: REQ, usd_cents: 100_000, fx_date: null, questionnaire: null });
});

Deno.test("chain: only live lines in the place's currency are in the chain, in signed order, each with the use SQL read", () => {
  const views = lineViews([
    row({ id: "b", status: "approved", decided_at: "x", signed_at: "2026-12-02T00:00:00Z", local_cents: 1_800_000 }),
    row({ id: "a", status: "approved", decided_at: "x", signed_at: "2026-12-01T00:00:00Z", local_cents: 1_000_000, fx_source: "legacy", usd_cents: null, fx_rate: null, fx_date: null }),
    row({ id: "c", status: "rejected", decided_at: "x", signed_at: "2026-12-03T00:00:00Z" }),
    row({ id: "d", status: "approved", decided_at: "x", ended_at: "y", end_note: "z", signed_at: "2026-11-01T00:00:00Z" }),
  ], "mxn", new Map([["a", 200_000], ["b", 500_000], ["d", 900_000]]));
  assertEquals(views.map((v) => [v.id, v.state, v.kind, v.seq, v.used_cents, v.remaining_cents]), [
    ["d", "ended", "signed", null, 0, 0],
    ["a", "live", "legacy", 1, 200_000, 800_000],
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
