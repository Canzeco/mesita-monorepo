import { assertEquals } from "jsr:@std/assert@1";
import { type NewLine, type RequestDeps, requestCreditLine } from "./credit-line-request.ts";
import { CREDIT_LINE_ERRORS, CREDIT_TERMS_VERSION, type CreditLineRow } from "./credit-lines.ts";
import { creditQuestions, markCatalogOptions, type SizeHistoryLine, sizeOpening } from "./credit-lines-catalog.ts";
import { lineViews } from "./credit-lines-views.ts";
import { parseCreditLineRequest } from "./credit-lines-parse.ts";
import { checkQuestionnaire, type Question, type StoredQuestionnaire } from "./credit-questionnaire.ts";
import { ANSWERS } from "./credit-questionnaire.test.ts";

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
    approvedLines: () => Promise.resolve([]),
    rate: () => Promise.resolve({ ok: true, quote: "MXN", rate: "18.00000000", rate_date: "2026-12-02", source: "ecb" }),
    takeSlot: () => Promise.resolve({ status: "allowed" }),
    giveBackSlot: () => Promise.resolve(),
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

/** A request as sent before the answers were required: what a line stored
 *  without a questionnaire replays as. */
const bare = { request_id: REQ, usd_cents: 100_000, fx_date: "2026-12-02", terms_version: CREDIT_TERMS_VERSION as string | null };
const ask = { ...bare, answers: ANSWERS as unknown };

function answered(over: Record<string, unknown> = {}, questions?: readonly Question[]): StoredQuestionnaire {
  const r = checkQuestionnaire({ ...ANSWERS, ...over }, questions);
  if (!r.ok) throw new Error(`fixture: ${r.error}`);
  return r.questionnaire;
}

Deno.test("request: a signed request freezes the rate, date, source, local amount, fee range and terms", async () => {
  const d = deps();
  const r = await requestCreditLine(d, ask);
  assertEquals(r.ok && r.replay, false);
  assertEquals(d.inserted[0], {
    request_id: REQ, livemode: false, usd_cents: 100_000, currency: "mxn",
    fx_rate: "18.00000000", fx_date: "2026-12-02", fx_source: "ecb", local_cents: 1_800_000,
    fee_min_bps: 200, fee_max_bps: 1000, fee_bps: 500,
    terms_version: CREDIT_TERMS_VERSION, text_sha256: "a".repeat(64), status: "pending",
    signed_by: "55555555-5555-4555-8555-555555555555", signed_by_email: "owner@example.com",
    questionnaire: answered(),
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
  assertEquals(await requestCreditLine(again, bare), { ok: true, replay: true, line: before });
  assertEquals(again.inserted.length, 0, "nothing is signed again under the new text");
});

// ── MESITA-5849: a request names the terms the owner read ──
// Legal path: a stored line's terms_version is the text the owner was shown,
// never a text bumped under an open dialog.

Deno.test("terms: a request that names an older version, or none, is terms_changed with the current version; nothing is read after it or stored", async () => {
  for (const terms_version of ["credit-2026-12", null, "credit-2099-01"]) {
    let rateReads = 0;
    const d = deps({ rate: () => (rateReads++, Promise.resolve({ ok: true, quote: "MXN", rate: "18.00000000", rate_date: "2026-12-02", source: "ecb" })) });
    const r = await requestCreditLine(d, { ...ask, terms_version });
    assertEquals(r, {
      ok: false, code: "terms_changed",
      error: "The credit line terms changed. Reload the page to read them and sign again",
      extra: { terms_version: CREDIT_TERMS_VERSION },
    });
    assertEquals([d.inserted.length, rateReads], [0, 0]);
  }
  assertEquals(CREDIT_LINE_ERRORS.terms_changed, { status: 409, retryable: true });
});

Deno.test("terms: the stored line's terms_version is always the version the request named", async () => {
  // Whatever version is current, a line is stored only when the request named
  // it, and it carries that same version and that text's sha256.
  for (const current of [CREDIT_TERMS_VERSION, "credit-2027-01"]) {
    for (const named of [CREDIT_TERMS_VERSION, "credit-2026-12", "credit-2027-01"]) {
      const d = deps({ terms: { version: current, sha256: "b".repeat(64) } });
      const r = await requestCreditLine(d, { ...ask, terms_version: named });
      if (named === current) {
        assertEquals([r.ok, d.inserted.length, d.inserted[0].terms_version, d.inserted[0].text_sha256], [true, 1, named, "b".repeat(64)]);
      } else {
        assertEquals([r.ok ? null : r.code, d.inserted.length], ["terms_changed", 0]);
      }
    }
  }
});

Deno.test("terms: a replayed request_id of a stored request answers the stored line, whatever version the retry names", async () => {
  const stored = row({ terms_version: "credit-2026-12", questionnaire: answered() });
  for (const terms_version of [CREDIT_TERMS_VERSION, "credit-2026-12", null]) {
    const d = deps({ byRequestId: () => Promise.resolve(stored) });
    assertEquals(await requestCreditLine(d, { ...ask, terms_version }), { ok: true, replay: true, line: stored });
    assertEquals(d.inserted.length, 0);
  }
});

// ── MESITA-5598: the questionnaire's answers travel with the request ──

Deno.test("request: the answers are stored on the row with the signed terms", async () => {
  const d = deps();
  const r = await requestCreditLine(d, ask);
  assertEquals(r.ok && r.replay, false);
  assertEquals(d.inserted[0].questionnaire, answered());
  assertEquals(d.inserted[0].questionnaire.find((a) => a.key === "tax_id"), {
    key: "tax_id", label: "Tax ID (RFC)", value: "TOR150101AB1", display: "TOR150101AB1",
  });
});

// ── MESITA-5651: the answers are required, and checked only on a new request ──

Deno.test("request: a new request with no answers is bad_questionnaire before every other guard, nothing read or stored", async () => {
  let later = 0;
  const watched = () =>
    deps({
      // Every other guard would refuse too: the answers are asked for first.
      isOwner: false,
      stripeCharging: false,
      contractSigned: false,
      pending: () => (later++, Promise.resolve(null)),
      rate: () => (later++, Promise.resolve({ ok: true, quote: "MXN", rate: "18.00000000", rate_date: "2026-12-02", source: "ecb" })),
    });
  for (const answers of [undefined, null]) {
    const d = watched();
    const r = await requestCreditLine(d, { ...bare, answers });
    assertEquals(r.ok ? null : [r.code, r.extra], ["bad_questionnaire", { field: null, reason: "missing" }]);
    assertEquals([later, d.inserted.length], [0, 0]);
  }
  const d = deps();
  const one = await requestCreditLine(d, { ...bare, answers: { ...ANSWERS, tax_id: "x".repeat(21) } });
  assertEquals(one.ok ? null : [one.code, one.extra], ["bad_questionnaire", { field: "tax_id", reason: "too_long" }]);
  // An empty object is a questionnaire with every answer missing.
  const empty = await requestCreditLine(d, { ...bare, answers: {} });
  assertEquals(empty.ok ? null : empty.extra, { field: "legal_name", reason: "missing" });
  assertEquals(d.inserted.length, 0);
  assertEquals(CREDIT_LINE_ERRORS.bad_questionnaire, { status: 400, retryable: false });
});

Deno.test("request: a new request is checked against the list in the place's currency and stores the ranges as that place read them", async () => {
  const sales = (d: ReturnType<typeof deps>) => d.inserted[0].questionnaire.find((a) => a.key === "monthly_sales")?.display;
  const mxn = deps();
  await requestCreditLine(mxn, ask);
  assertEquals(sales(mxn), "MX$500,000 to MX$1,000,000");
  const usd = deps({
    currency: "USD",
    rate: () => Promise.resolve({ ok: true, quote: "USD", rate: "1.00000000", rate_date: "2026-12-02", source: "identity" }),
    approvedLines: () => Promise.resolve([{ usd_cents: 100_000, status: "approved", fx_source: "identity", accepted_at: "2026-12-03T00:00:00Z" }]),
  });
  await requestCreditLine(usd, ask);
  assertEquals(sales(usd), "US$500,000 to US$1,000,000");
});

Deno.test("request: a replayed request_id with the same answers is the stored line; other answers, or answers against none, is request_id_conflict", async () => {
  // As the row reads back from jsonb.
  const stored = row({ questionnaire: JSON.parse(JSON.stringify(answered())) });
  const send = (line: CreditLineRow, answers: unknown) =>
    requestCreditLine(deps({ byRequestId: () => Promise.resolve(line) }), { ...bare, answers });
  assertEquals(await send(stored, ANSWERS), { ok: true, replay: true, line: stored });
  // The body is compared as the check stored it: text trimmed.
  assertEquals((await send(stored, { ...ANSWERS, legal_name: `  ${ANSWERS.legal_name} ` })).ok, true);
  const other = await send(stored, { ...ANSWERS, locations: 4 });
  assertEquals(other.ok ? null : [other.code, other.error, other.extra], [
    "request_id_conflict", "This request was already sent with other answers", { line_id: stored.id, usd_cents: 100_000 },
  ]);
  const dropped = await send(stored, null);
  assertEquals(dropped.ok ? null : dropped.code, "request_id_conflict", "the stored request had answers, the replay none");
  const { signer: _signer, ...fewer } = ANSWERS;
  assertEquals((await send(stored, fewer)).ok, false, "one answer fewer");
  assertEquals((await send(stored, { ...ANSWERS, extra: true })).ok, false, "one answer more");
  assertEquals((await send(stored, [ANSWERS])).ok, false, "not an object of answers");
  const added = await send(row(), ANSWERS);
  assertEquals(added.ok ? null : added.code, "request_id_conflict", "the stored request had none, the replay answers");
  // A line stored before the answers were required replays with none.
  assertEquals((await send(row(), undefined)).ok, true);
  assertEquals((await send(row({ questionnaire: null }), null)).ok, true);
  // The amount is still named first when both differ.
  const both = await requestCreditLine(deps({ byRequestId: () => Promise.resolve(stored) }), { ...bare, usd_cents: 1_000_000, answers: { ...ANSWERS, locations: 4 } });
  assertEquals(both.ok ? null : both.error, "This request was already sent for US$1,000");
});

Deno.test("request: a replay of a stored request answers the stored line after the question list changed", async () => {
  // The request was stored against an earlier list: a question since
  // retired, a sales range since removed, a limit since lowered and a
  // question since added. Today's check refuses these answers.
  const earlier: Question[] = [
    { key: "legal_name", label: "Legal name of the business", kind: "text", max: 400 },
    { key: "monthly_sales", label: "Average monthly sales", kind: "choice", options: [{ value: "retired_range", label: "A range no longer offered" }] },
    { key: "seats", label: "Seats", kind: "integer", min: 1, max: 5000 },
  ];
  const sent = { legal_name: "L".repeat(300), monthly_sales: "retired_range", seats: 80 };
  const then = checkQuestionnaire(sent, earlier);
  if (!then.ok) throw new Error(`fixture: ${then.error}`);
  assertEquals(checkQuestionnaire(sent, creditQuestions("MXN")).ok, false, "today's list refuses them");
  const stored = row({ questionnaire: JSON.parse(JSON.stringify(then.questionnaire)) });

  // Every guard of a new request would refuse: the retry reads none of them.
  const d = deps({ byRequestId: () => Promise.resolve(stored), isOwner: false, stripeCharging: false, contractSigned: false });
  assertEquals(await requestCreditLine(d, { ...bare, answers: sent }), { ok: true, replay: true, line: stored });
  assertEquals(d.inserted.length, 0);

  // Other answers under the same id are still the conflict, valid today or not.
  for (const answers of [{ ...sent, seats: 81 }, ANSWERS]) {
    const other = await requestCreditLine(deps({ byRequestId: () => Promise.resolve(stored) }), { ...bare, answers });
    assertEquals(other.ok ? null : [other.code, other.error], ["request_id_conflict", "This request was already sent with other answers"]);
  }
});

Deno.test("request: lang reads the refusal in the owner's language, the stored row in English for staff; a replay sent in another language answers the stored line", async () => {
  const d = deps();
  const r = await requestCreditLine(d, { ...ask, lang: "es-MX" });
  assertEquals(r.ok && r.replay, false);
  const stored = d.inserted[0].questionnaire;
  // MESITA-5956: an es-MX owner's row reads as an English owner's.
  const inEnglish = deps();
  await requestCreditLine(inEnglish, { ...ask, lang: "en" });
  assertEquals(stored, inEnglish.inserted[0].questionnaire);
  assertEquals(stored.find((a) => a.key === "monthly_sales")?.display, "MX$500,000 to MX$1,000,000");
  assertEquals(stored.find((a) => a.key === "legal_name")?.label, "Legal name of the business");
  assertEquals(stored.find((a) => a.key === "issues_invoices")?.display, "Yes");
  assertEquals(stored.map((a) => a.key), answered().map((a) => a.key));
  const bad = await requestCreditLine(deps(), { ...bare, answers: { ...ANSWERS, years_operating: 1.5 }, lang: "es-MX" });
  assertEquals(bad.ok ? null : [bad.code, bad.error, bad.extra], [
    "bad_questionnaire", `"Años en operación" debe ser un número entero`, { field: "years_operating", reason: "wrong_type" },
  ]);
  // The line asked in Spanish, retried from an English console, is the same request.
  const line = row({ questionnaire: JSON.parse(JSON.stringify(stored)) });
  const again = deps({ byRequestId: () => Promise.resolve(line) });
  assertEquals(await requestCreditLine(again, { ...ask, lang: "en" }), { ok: true, replay: true, line });
  assertEquals(again.inserted.length, 0);
  assertEquals(parseCreditLineRequest({ request_id: REQ, usd_cents: 100_000, lang: "es-MX" }), {
    request_id: REQ, usd_cents: 100_000, fx_date: null, terms_version: null, answers: null, lang: "es-MX",
  });
});

// Not two transactions: the insert is stubbed to lose. What is pinned is the
// loser's branch, after the unique index refused its insert.
Deno.test("request: an insert the unique index refuses for its request_id re-reads the stored line and answers by what it holds", async () => {
  // The first lookup reads no stored line; the insert hits
  // place_credit_lines_place_request (23505 → "replay") and the line that
  // got there first is read again.
  const losing = (winner: CreditLineRow) => {
    let reads = 0;
    return deps({
      byRequestId: () => Promise.resolve(reads++ === 0 ? null : winner),
      insert: () => Promise.resolve("replay"),
    });
  };
  const winner = row({ questionnaire: answered() });
  const same = await requestCreditLine(losing(winner), ask);
  assertEquals(same, { ok: true, replay: true, line: winner }, "the same payload twice is one request");
  const differs = await requestCreditLine(losing(winner), { ...bare, answers: { ...ANSWERS, average_bill: 900 } });
  assertEquals(differs.ok ? null : [differs.code, differs.error, differs.extra], [
    "request_id_conflict", "This request was already sent with other answers", { line_id: winner.id },
  ]);
  const amount = await requestCreditLine(losing(row({ usd_cents: 1_000_000, questionnaire: answered() })), ask);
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
  // MESITA-6751: an approved line waiting for the owner holds the slot too.
  assertEquals(await code(deps({ pending: () => Promise.resolve(row({ status: "approved", decided_at: "x" })) })), "accept_pending");
  assertEquals(await code(deps({ rate: () => Promise.resolve({ ok: false, code: "fx_unavailable", status: 503, error: "x", retry_after_s: 300 }) })), "fx_unavailable");
  assertEquals(await code(deps({ rate: () => Promise.resolve({ ok: false, code: "fx_stale", status: 503, error: "x" }) })), "fx_stale");
  assertEquals(await code(deps({ insert: () => Promise.resolve("pending_exists") })), "pending_exists", "an insert the one-pending index refuses");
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
  const replay = await requestCreditLine(deps({ byRequestId: () => Promise.resolve(stored), isOwner: false, stripeCharging: false, contractSigned: false }), bare);
  assertEquals(replay, { ok: true, replay: true, line: stored });
  const conflict = await requestCreditLine(deps({ byRequestId: () => Promise.resolve(stored) }), { ...bare, usd_cents: 1_000_000 });
  assertEquals(conflict.ok ? null : conflict.code, "request_id_conflict");
});

Deno.test("request: USD places sign at the identity rate even without a preview date", async () => {
  const d = deps({
    currency: "USD",
    rate: () => Promise.resolve({ ok: true, quote: "USD", rate: "1.00000000", rate_date: "2026-12-02", source: "identity" }),
    approvedLines: () => Promise.resolve([{ usd_cents: 100_000, status: "approved", fx_source: "identity", accepted_at: "2026-12-03T00:00:00Z" }]),
  });
  const r = await requestCreditLine(d, { ...ask, fx_date: null, usd_cents: 1_000_000 });
  assertEquals(r.ok, true);
  assertEquals([d.inserted[0].fx_source, d.inserted[0].local_cents], ["identity", 1_000_000]);
});

Deno.test("request body: request_id uuid, integer usd_cents, optional fx_date", () => {
  assertEquals(parseCreditLineRequest({ request_id: "x", usd_cents: 100_000 }), { code: "bad_request", error: "request_id must be a uuid" });
  assertEquals("code" in (parseCreditLineRequest({ request_id: REQ, usd_cents: "100000" }) as object), true);
  assertEquals(parseCreditLineRequest({ request_id: REQ, usd_cents: 100_000 }), { request_id: REQ, usd_cents: 100_000, fx_date: null, terms_version: null, answers: null, lang: "en" });
  // The answers pass through as sent: requestCreditLine compares a replay
  // with the stored row before it checks a new request against the list.
  const odd = { retired_question: "x" };
  assertEquals(parseCreditLineRequest({ request_id: REQ, usd_cents: 100_000, questionnaire: odd }), { request_id: REQ, usd_cents: 100_000, fx_date: null, terms_version: null, answers: odd, lang: "en" });
  // MESITA-5849: the terms version the box showed, as sent; a non-string is bad_request.
  assertEquals(parseCreditLineRequest({ request_id: REQ, usd_cents: 100_000, terms_version: "credit-2026-12" }), { request_id: REQ, usd_cents: 100_000, fx_date: null, terms_version: "credit-2026-12", answers: null, lang: "en" });
  for (const bad of [7, "", "x".repeat(65), {}]) {
    assertEquals(parseCreditLineRequest({ request_id: REQ, usd_cents: 100_000, terms_version: bad }), { code: "bad_request", error: "terms_version must be a terms version" });
  }
});

Deno.test("chain: only live lines in the place's currency are in the chain, in signed order, each with the use SQL read", () => {
  const views = lineViews([
    row({ id: "b", status: "approved", decided_at: "x", accepted_at: "x", signed_at: "2026-12-02T00:00:00Z", local_cents: 1_800_000 }),
    row({ id: "a", status: "approved", decided_at: "x", accepted_at: "x", signed_at: "2026-12-01T00:00:00Z", local_cents: 1_000_000, fx_source: "legacy", usd_cents: null, fx_rate: null, fx_date: null }),
    row({ id: "c", status: "rejected", decided_at: "x", signed_at: "2026-12-03T00:00:00Z" }),
    row({ id: "d", status: "approved", decided_at: "x", accepted_at: "x", ended_at: "y", end_note: "z", signed_at: "2026-11-01T00:00:00Z" }),
    // MESITA-6751: approved, waiting for the owner: not live, not in the chain.
    row({ id: "e", status: "approved", decided_at: "x", signed_at: "2026-12-04T00:00:00Z" }),
  ], "mxn", new Map([["a", 200_000], ["b", 500_000], ["d", 900_000], ["e", 100_000]]));
  assertEquals(views.map((v) => [v.id, v.state, v.kind, v.seq, v.used_cents, v.remaining_cents]), [
    ["d", "ended", "signed", null, 0, 0],
    ["a", "live", "legacy", 1, 200_000, 800_000],
    ["b", "live", "signed", 2, 500_000, 1_300_000],
    ["c", "rejected", "signed", null, 0, 0],
    ["e", "to_accept", "signed", null, 0, 0],
  ]);
  assertEquals(views[2].fx_rate, "18.0000");
});

Deno.test("fee inputs: 0 ≤ min ≤ current ≤ max ≤ 20 %, absent keeps the saved one", async () => {
  const { readFeeInput } = await import("./credit-lines-catalog.ts");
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

// ── MESITA-5686: sizes open in order ──
// US$1,000 first; US$10,000 once an approved catalog US$1,000 line is held
// (live or ended); US$100,000 once a US$10,000 one is. Legacy and manual
// lines open nothing. The door refuses a closed size whatever the dialog shows.

const held = (usd_cents: number | null, over: Partial<SizeHistoryLine> = {}): SizeHistoryLine =>
  ({ usd_cents, status: "approved", fx_source: "ecb", accepted_at: "2026-12-03T00:00:00Z", ...over });

Deno.test("sizes: the one rule, sizeOpening", () => {
  const open = (lines: SizeHistoryLine[], usd: number) => {
    const s = sizeOpening(lines, usd);
    return s.open ? "open" : s.needs_usd_cents;
  };
  // MESITA-6750: three sizes. No history: US$1,000 only.
  assertEquals([open([], 100_000), open([], 1_000_000), open([], 10_000_000)], ["open", 100_000, 1_000_000]);
  // An approved US$10,000 opens US$100,000; an ended one too.
  assertEquals(open([held(1_000_000)], 10_000_000), "open");
  // An approved US$1,000 opens US$10,000; US$1,000 stays open (a size held may be asked again).
  assertEquals([open([held(100_000)], 1_000_000), open([held(1_000_000)], 100_000)], ["open", "open"]);
  // An ended line still counts: the place had it. A USD place's identity line counts.
  assertEquals(open([row({ usd_cents: 100_000, status: "approved", decided_at: "x", accepted_at: "x", ended_at: "y", end_note: "z" })], 1_000_000), "open");
  // MESITA-6751: an approved line the owner never accepted opens nothing.
  assertEquals(open([held(100_000, { accepted_at: null })], 1_000_000), 100_000);
  assertEquals(open([held(100_000, { fx_source: "identity" })], 1_000_000), "open");
  // Pending, rejected and withdrawn lines open nothing.
  for (const status of ["pending", "rejected", "withdrawn"] as const) {
    assertEquals(open([held(100_000, { status })], 1_000_000), 100_000, status);
  }
  // Carried-over and granted lines open nothing, whatever their amount.
  assertEquals(open([held(null, { fx_source: "legacy" }), held(100_000, { fx_source: "manual" })], 1_000_000), 100_000);
});

Deno.test("sizes (MESITA-6750): US$100,000 opens on an approved US$10,000 line; any other amount is amount_not_in_catalog", async () => {
  // Locked until a US$10,000 catalog line was approved; a US$1,000 one is not enough.
  const one = deps({ approvedLines: () => Promise.resolve([held(100_000)]) });
  const locked = await requestCreditLine(one, { ...ask, usd_cents: 10_000_000 });
  assertEquals(locked.ok ? null : [locked.code, locked.extra], ["size_locked", { needs_usd_cents: 1_000_000 }]);
  assertEquals(one.inserted.length, 0);
  const both = deps({ approvedLines: () => Promise.resolve([held(100_000), held(1_000_000)]) });
  const r = await requestCreditLine(both, { ...ask, usd_cents: 10_000_000 });
  assertEquals(r.ok ? r.line.usd_cents : r.code, 10_000_000);
  const odd = deps();
  const bad = await requestCreditLine(odd, { ...ask, usd_cents: 5_000_000 });
  assertEquals(bad.ok ? null : [bad.code, bad.error], ["amount_not_in_catalog", "Pick US$1,000, US$10,000 or US$100,000"]);
  assertEquals(odd.inserted.length, 0);
});

Deno.test("sizes: a place with no approved catalog line may request US$1,000 only; US$10,000 is size_locked, 409, nothing stored", async () => {
  const d = deps();
  const ten = await requestCreditLine(d, { ...ask, usd_cents: 1_000_000 });
  assertEquals(ten.ok ? null : [ten.code, ten.extra, ten.error], ["size_locked", { needs_usd_cents: 100_000 }, "US$10,000 opens once Mesita approves a US$1,000 line"]);
  assertEquals(d.inserted.length, 0);
  assertEquals(CREDIT_LINE_ERRORS.size_locked, { status: 409, retryable: false });
  const one = await requestCreditLine(d, ask);
  assertEquals([one.ok, d.inserted.map((l) => l.usd_cents)], [true, [100_000]]);
});

Deno.test("sizes: an approved US$1,000 opens US$10,000; a size held may be asked again", async () => {
  const ask$ = async (lines: SizeHistoryLine[], usd: number) => {
    const d = deps({ approvedLines: () => Promise.resolve(lines) });
    const r = await requestCreditLine(d, { ...ask, usd_cents: usd });
    return r.ok ? d.inserted[0].usd_cents : r.code;
  };
  assertEquals(await ask$([held(100_000)], 1_000_000), 1_000_000);
  assertEquals(await ask$([held(100_000)], 100_000), 100_000, "several lines of one size are legal");
  assertEquals(await ask$([held(null, { fx_source: "legacy" })], 1_000_000), "size_locked", "a carried-over line opens nothing");
  assertEquals(await ask$([held(100_000, { fx_source: "manual" })], 1_000_000), "size_locked", "a granted line opens nothing");
});

Deno.test("sizes: checked after the catalog and before the currency and the pending request; a replay is answered before it", async () => {
  const code = async (d: RequestDeps, a = ask) => {
    const r = await requestCreditLine(d, a);
    return r.ok ? "ok" : r.code;
  };
  const big = { ...ask, usd_cents: 1_000_000 };
  assertEquals(await code(deps({ contractSigned: false }), big), "needs_contract");
  assertEquals(await code(deps(), { ...ask, usd_cents: 500_000 }), "amount_not_in_catalog");
  assertEquals(await code(deps({ currency: "COP" }), big), "size_locked");
  assertEquals(await code(deps({ pending: () => Promise.resolve(row()) }), big), "size_locked");
  // A request stored before the rule (a pending US$100,000) still answers its line.
  const stored = row({ usd_cents: 10_000_000, questionnaire: null });
  const replay = await requestCreditLine(deps({ byRequestId: () => Promise.resolve(stored) }), { ...bare, usd_cents: 10_000_000 });
  assertEquals(replay, { ok: true, replay: true, line: stored });
});

Deno.test("sizes: concurrent requests for a closed size are all refused and store nothing; for an open size one is stored", async () => {
  let reads = 0;
  const d = deps({ approvedLines: () => (reads++, Promise.resolve([])) });
  const closed = await Promise.all([0, 1, 2].map(() => requestCreditLine(d, { ...ask, usd_cents: 1_000_000 })));
  assertEquals(closed.map((r) => (r.ok ? "ok" : r.code)), ["size_locked", "size_locked", "size_locked"]);
  assertEquals([reads, d.inserted.length], [3, 0]);
  let slots = 1;
  const inserted: NewLine[] = [];
  const race = deps({
    approvedLines: () => Promise.resolve([held(100_000)]),
    insert: (r) => {
      if (slots-- <= 0) return Promise.resolve("pending_exists");
      inserted.push(r);
      return Promise.resolve(row({ ...r, id: "66666666-6666-4666-8666-666666666666" }));
    },
  });
  const open = await Promise.all([0, 1].map((i) =>
    requestCreditLine(race, { ...ask, usd_cents: 1_000_000, request_id: `7777777${i}-7777-4777-8777-777777777777` })
  ));
  assertEquals(open.map((r) => (r.ok ? "ok" : r.code)).sort(), ["ok", "pending_exists"]);
  assertEquals(inserted.map((l) => l.usd_cents), [1_000_000]);
});

Deno.test("sizes: the catalog marks each size by the same rule, with the sentence the refusal reads", () => {
  const options = [100_000, 1_000_000].map((usd_cents) => ({ usd_cents, local_cents: usd_cents * 18 }));
  assertEquals(markCatalogOptions(options, []).map((o) => [o.usd_cents, o.open, o.needs_usd_cents, o.closed_code, o.closed_reason]), [
    [100_000, true, null, null, null],
    [1_000_000, false, 100_000, "needs_smaller", "US$10,000 opens once Mesita approves a US$1,000 line"],
  ]);
  assertEquals(markCatalogOptions(options, [held(100_000)]).map((o) => o.open), [true, true]);
  assertEquals(markCatalogOptions(options, null).map((o) => [o.open, o.closed_code, o.closed_reason]), [
    [true, null, null],
    [false, "lines_unread", "Couldn't read your credit lines. Reload the page."],
  ]);
  assertEquals(markCatalogOptions(options, [])[0].local_cents, 1_800_000, "the preview amount is kept");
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
    { rate: () => Promise.resolve({ ok: true as const, quote: "MXN", rate: "18.5", rate_date: "2026-12-03", source: "ecb" as const }) },
  ] as Partial<RequestDeps>[]) {
    const r = await requestCreditLine(deps({ ...over, takeSlot }), ask);
    assertEquals(r.ok, false);
  }
  assertEquals((await requestCreditLine(deps({ takeSlot }), { ...ask, terms_version: null })).ok, false);
  assertEquals(taken, 0);
  // A replay of a stored request answers it with no slot taken.
  const stored = row({ questionnaire: answered() });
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
  const winner = row({ questionnaire: answered() });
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
  assertEquals(requestLimitSentence("2027-01-03T12:00:00Z"), "Your place has reached its limit of credit requests. You can ask again on 3 January 2027.");
  assertEquals(requestLimitSentence(null), "Your place has reached its limit of credit requests. You can ask again in a few days.");
  const d = deps({ takeSlot: () => Promise.resolve({ status: "refused", retryAt: "2027-01-03T23:30:00Z" }) });
  const r = await requestCreditLine(d, ask);
  assertEquals(r.ok ? null : r.error, "Your place has reached its limit of credit requests. You can ask again on 3 January 2027.");
});
