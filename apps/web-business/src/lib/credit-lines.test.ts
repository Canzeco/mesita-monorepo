// Credit lines (MESITA-5432): the money decisions behind the Offers Setup
// row and the request dialog. A money flow under the MVP test rule: which
// action a place is offered, and whether a retry replays or renews the
// signed request.
import { describe, expect, it } from "vitest";
import { moneyLabel } from "@mesita/place-profile/lib/money";
import en from "@/i18n/locales/credit/en.json";
import esMX from "@/i18n/locales/credit/es-MX.json";
import ptBR from "@/i18n/locales/credit/pt-BR.json";
import { createConsoleI18n } from "@/i18n/config";
import { afterSend, blockSentence, closedReason, creditLineCase, money, REQUEST_LIMIT, retryDay, TERMS_CHANGED, termsChangedSinceLastLine, type CreditLineCaseInputs, type CreditLineCatalog, type CreditLineView } from "./credit-lines";

describe("money", () => {
  it("reads every amount in the one format, the consumer app's", () => {
    expect(money(115_000, "MXN")).toBe("MX$1,150");
    expect(money(17_050, "mxn")).toBe("MX$170.50");
    expect(money(100_000, "USD")).toBe("US$1,000");
    expect(money(2_999, "usd")).toBe("US$29.99");
    for (const [cents, currency] of [[0, "MXN"], [1_800_000, "MXN"], [12_345, "USD"], [500, "CAD"], [900, "EUR"]] as const) {
      expect(money(cents, currency)).toBe(moneyLabel(cents, currency));
    }
  });
});

describe("afterSend", () => {
  it("success closes, refreshes and takes a new request id", () => {
    expect(afterSend({ ok: true })).toEqual({ close: true, newRequestId: true, refresh: true, openTerms: false, dialogError: null, pageError: null });
  });
  it("rate_changed with the new rate refreshes the preview and renews the id", () => {
    const a = afterSend({ ok: false, error: "The rate changed", code: "rate_changed", extra: { fx_rate: "18.1" } });
    expect(a).toMatchObject({ close: false, newRequestId: true, refresh: true, dialogError: "The rate changed" });
  });
  it("rate_changed without the new rate is a plain refusal that keeps the id", () => {
    expect(afterSend({ ok: false, error: "x", code: "rate_changed", extra: null })).toMatchObject({ newRequestId: false, refresh: false, close: false });
  });
  it("pending_exists closes the dialog and reports on the page", () => {
    expect(afterSend({ ok: false, error: "Already waiting", code: "pending_exists" })).toEqual({
      close: true, newRequestId: false, refresh: true, openTerms: false, dialogError: null, pageError: "Already waiting",
    });
  });
  it("no answer keeps the id so a retry replays the same signed request", () => {
    expect(afterSend({ ok: false, error: "Mesita didn't answer.", code: null })).toEqual({
      close: false, newRequestId: false, refresh: true, openTerms: false, dialogError: "Mesita didn't answer.", pageError: null,
    });
  });
  it("request_id_conflict renews the id so the next send is not refused again", () => {
    expect(afterSend({ ok: false, error: "Conflict", code: "request_id_conflict" })).toMatchObject({ newRequestId: true, refresh: true, close: false });
  });
  it("a refused answer keeps the dialog, the id and the page as they are; a changed question list refetches it", () => {
    expect(afterSend({ ok: false, error: '"Number of locations" must be between 1 and 10000', code: "bad_questionnaire", extra: { field: "locations", reason: "out_of_range" } }, ["locations"])).toEqual({
      close: false, newRequestId: false, refresh: false, openTerms: false, dialogError: '"Number of locations" must be between 1 and 10000', pageError: null,
    });
    expect(afterSend({ ok: false, error: "The questions changed.", code: "bad_questionnaire", extra: { field: "gone", reason: "unknown_question" } })).toMatchObject({
      close: false, newRequestId: false, refresh: true, dialogError: "The questions changed.",
    });
  });
  it("a refused answer for a question the dialog does not draw refetches the list (MESITA-5849)", () => {
    const refused = { ok: false as const, error: '"Tax ID" is required', code: "bad_questionnaire", extra: { field: "tax_id", reason: "missing" } };
    expect(afterSend(refused, ["locations", "legal_name"])).toMatchObject({ close: false, newRequestId: false, refresh: true, dialogError: '"Tax ID" is required' });
    expect(afterSend(refused, ["tax_id"])).toMatchObject({ refresh: false });
    // No field named (no answers at all): nothing to look for in the list.
    expect(afterSend({ ok: false, error: "Answer the questions", code: "bad_questionnaire", extra: { field: null, reason: "missing" } }, [])).toMatchObject({ refresh: false });
  });
  it("terms_changed refetches the terms, opens them and waits for a new tap (MESITA-5849)", () => {
    expect(afterSend({ ok: false, error: "The credit line terms changed. Reload the page to read them and sign again", code: "terms_changed", extra: { terms_version: "credit-2026-12-2" } })).toEqual({
      close: false, newRequestId: true, refresh: true, openTerms: true, dialogError: TERMS_CHANGED, pageError: null,
    });
  });
  it("size_locked refetches so the dialog greys the size, keeps the id and stays open (MESITA-5686)", () => {
    expect(afterSend({ ok: false, error: "US$10,000 opens once Mesita approves a US$1,000 line", code: "size_locked", extra: { needs_usd_cents: 100_000 } }, [], { usdCents: 1_000_000 })).toEqual({
      close: false, newRequestId: false, refresh: true, openTerms: false, dialogError: "US$10,000 opens once Mesita approves a US$1,000 line", pageError: null,
    });
  });
  it("a refused size reads in the owner's language with both amounts, from the server's needs_usd_cents (MESITA-5956)", () => {
    const locked = { ok: false as const, error: "US$100,000 opens once Mesita approves a US$10,000 line", code: "size_locked", extra: { needs_usd_cents: 1_000_000 } };
    expect(afterSend(locked, [], { usdCents: 10_000_000, t: createConsoleI18n("es-MX").t }).dialogError).toBe("US$100,000 se abre cuando Mesita apruebe una línea de US$10,000");
    expect(afterSend(locked, [], { usdCents: 10_000_000, t: createConsoleI18n("pt-BR").t }).dialogError).toBe("US$100,000 abre quando a Mesita aprovar uma linha de US$10,000");
    // No size named (an older server) or no size sent: the server's sentence.
    expect(afterSend({ ...locked, extra: null }, [], { usdCents: 10_000_000, t: createConsoleI18n("es-MX").t }).dialogError).toBe(locked.error);
    expect(afterSend(locked).dialogError).toBe(locked.error);
  });
  it("a closed size reads by the server's code, not by its sentence (MESITA-5956)", () => {
    const size = { usd_cents: 1_000_000, local_cents: 18_000_000, open: false };
    expect(closedReason({ ...size, closed_code: "needs_smaller", needs_usd_cents: 100_000, closed_reason: "English" })).toEqual({
      key: "credit.sizeOpensOnce", values: { amount: "US$10,000", needs: "US$1,000" },
    });
    expect(closedReason({ ...size, closed_code: "lines_unread", needs_usd_cents: null, closed_reason: "English" })).toEqual({ key: "credit.linesUnread", values: {} });
    // An older server: no code, the same reading.
    expect(closedReason({ ...size, needs_usd_cents: 100_000, closed_reason: "English" }).key).toBe("credit.sizeOpensOnce");
    expect(closedReason({ ...size, needs_usd_cents: null, closed_reason: "English" }).key).toBe("credit.linesUnread");
    expect(closedReason(size)).toEqual({ key: "credit.sizeClosed", values: { amount: "US$10,000" } });
  });
  it("request_limit stays open with the limit sentence and the day a slot frees, nothing refetched (MESITA-5766, MESITA-5895)", () => {
    expect(afterSend({ ok: false, error: "server text", code: "request_limit", extra: { retry_at: "2027-01-03T12:00:00Z" } })).toEqual({
      close: false, newRequestId: false, refresh: false, openTerms: false, dialogError: REQUEST_LIMIT, pageError: null, limitRetryAt: "2027-01-03T12:00:00Z",
    });
    expect(afterSend({ ok: false, error: "server text", code: "request_limit", extra: null }).limitRetryAt).toBeNull();
  });
  it("the limit sentence is one catalog key in all three languages, each naming the day (MESITA-5895)", () => {
    for (const catalog of [en, esMX, ptBR]) {
      expect(catalog.requestLimit).toContain("{{date}}");
      expect(catalog.requestLimitSoon).not.toContain("{{date}}");
    }
    expect(REQUEST_LIMIT).toBe("credit.requestLimit");
    expect(retryDay("2027-01-03T12:00:00Z", "en-GB")).toBe("3 January 2027");
    expect(retryDay(null, "en")).toBeNull();
    expect(retryDay("nope", "en")).toBeNull();
  });
  it("any other refusal keeps the id and stays open", () => {
    expect(afterSend({ ok: false, error: "No", code: "amount_not_in_catalog" })).toEqual({
      close: false, newRequestId: false, refresh: false, openTerms: false, dialogError: "No", pageError: null,
    });
  });
});

const NOW = Date.parse("2026-12-02T12:00:00Z");
const line = (o: Partial<CreditLineView>): CreditLineView => ({
  id: "l1", seq: 1, state: "live", kind: "legacy", usd_cents: null, currency: "MXN", local_cents: 5_000_000,
  fx_rate: null, fx_date: null, fx_source: "legacy", fee_min_bps: 500, fee_max_bps: 500, fee_bps: 500,
  terms_version: "legacy-2026-12", signed_at: "2026-11-29T12:00:00Z", signed_by_email: null, decided_at: "2026-11-29T12:00:00Z",
  decision_note: null, ended_at: null, end_note: null, used_cents: 3_535_600, remaining_cents: 1_464_400, ...o,
});
const catalog = (o: Partial<CreditLineCatalog> = {}): CreditLineCatalog => ({
  currency: "MXN", supported: true, fx: { rate: "18.0000", rate_date: "2026-11-28", source: "ecb" }, fx_error: null,
  options: [{ usd_cents: 100_000, local_cents: 1_800_000 }], fee: { min_bps: 200, max_bps: 1000, fee_bps: 500 },
  terms: { version: "credit-2026-12", text: "Terms" }, can_request: true, blocked_by: null, signer: { name: "Pat", email: null }, ...o,
});
const base = (o: Partial<CreditLineCaseInputs> = {}): CreditLineCaseInputs => ({
  limit: { limit_cents: 5_000_000, outstanding_cents: 3_535_600, fee_bps: 500 },
  lines: [line({})], catalog: catalog(), currency: "MXN", takesCards: true, agreementSigned: true, now: NOW,
  formatDay: (iso) => (iso ? iso.slice(0, 10) : ""), ...o,
});
const pending = line({ id: "p1", seq: null, state: "pending", kind: "signed", usd_cents: 1_000_000, local_cents: 18_000_000, signed_at: "2026-12-02T10:00:00Z", decided_at: null });

describe("creditLineCase", () => {
  it("1: an unreadable limit offers nothing", () => {
    expect(creditLineCase(base({ limit: null }))).toMatchObject({ case: 1, action: "none" });
  });
  it("2: an unsupported currency links to Mesita and offers nothing", () => {
    expect(creditLineCase(base({ catalog: catalog({ supported: false }) }))).toMatchObject({ case: 2, action: "none", link: { label: "Contact Mesita" } });
  });
  it("3: Stripe not charging sends the owner to Stripe; a non-owner gets words only", () => {
    expect(creditLineCase(base({ takesCards: false }))).toMatchObject({ case: 3, action: "none", link: { href: "#stripe-account" } });
    expect(creditLineCase(base({ catalog: catalog({ blocked_by: "stripe_not_charging" }) }))).toMatchObject({ case: 3 });
    expect(creditLineCase(base({ takesCards: false, catalog: catalog({ blocked_by: "not_owner" }) }))).toMatchObject({ case: 3, line: "The owner needs to connect Stripe.", link: null });
  });
  it("4: an unsigned agreement with no live line offers nothing", () => {
    expect(creditLineCase(base({ agreementSigned: false, lines: [] }))).toMatchObject({ case: 4, action: "none" });
  });
  it("an outdated agreement with a live line keeps the usage line and Request more", () => {
    expect(creditLineCase(base({ agreementSigned: false }))).toMatchObject({ case: 8, action: "request_more" });
  });
  it("a live line the server blocks with needs_contract offers the signature, never a dead Request more", () => {
    const c = creditLineCase(base({ agreementSigned: false, catalog: catalog({ can_request: false, blocked_by: "needs_contract" }) }));
    expect(c).toMatchObject({ case: 8, action: "none", link: { href: "#loyalty-cards-agreement" } });
    expect(c.line).toContain("MX$35,356 of MX$50,000 used");
    expect(blockSentence("needs_contract")).toContain("Sign the Credits Agreement");
    expect(blockSentence(null)).toBeNull();
  });
  it("5: no catalog offers nothing, but a live line keeps its usage", () => {
    expect(creditLineCase(base({ catalog: null }))).toMatchObject({ case: 5, action: "none" });
    expect(creditLineCase(base({ catalog: null })).line).toContain("MX$35,356 of MX$50,000 used");
  });
  it("6: a pending request with no live line offers Withdraw to the owner only", () => {
    expect(creditLineCase(base({ lines: [pending] }))).toMatchObject({ case: 6, action: "withdraw" });
    expect(creditLineCase(base({ lines: [pending], catalog: catalog({ blocked_by: "not_owner" }) }))).toMatchObject({ case: 6, action: "none" });
  });
  it("7: no line offers Request to the owner, nothing to anyone else", () => {
    expect(creditLineCase(base({ lines: [] }))).toMatchObject({ case: 7, action: "request" });
    expect(creditLineCase(base({ lines: [], catalog: catalog({ blocked_by: "not_owner" }) }))).toMatchObject({ case: 7, action: "none" });
  });
  it("8: a live line shows its usage and Request more", () => {
    const c = creditLineCase(base());
    expect(c).toMatchObject({ case: 8, action: "request_more" });
    expect(c.line).toBe("MX$35,356 of MX$50,000 used · Mesita fee 5%");
  });
  it("8: a live line with a pending request offers Withdraw, even though the server blocks with pending_exists", () => {
    const c = creditLineCase(base({ lines: [line({}), pending], catalog: catalog({ blocked_by: "pending_exists" }) }));
    expect(c).toMatchObject({ case: 8, action: "withdraw" });
    expect(c.line).toContain("US$10,000 waiting for Mesita");
  });
  it("8: a signed line approved this week is a suffix; a non-owner gets no button", () => {
    const fresh = line({ id: "s1", seq: 2, kind: "signed", usd_cents: 1_000_000, local_cents: 18_000_000, decided_at: "2026-12-01T12:00:00Z", signed_at: "2026-12-01T10:00:00Z" });
    expect(creditLineCase(base({ lines: [line({}), fresh] })).line).toContain("MX$180,000 added 2026-12-01");
    expect(creditLineCase(base({ catalog: catalog({ blocked_by: "not_owner" }) }))).toMatchObject({ case: 8, action: "none" });
  });
  it("a rejected last request carries Mesita's note; a newer pending or approved line carries none (MESITA-5604)", () => {
    const rejected = line({ id: "r1", seq: null, state: "rejected", kind: "signed", usd_cents: 1_000_000, signed_at: "2026-12-01T10:00:00Z", decided_at: "2026-12-01T12:00:00Z", decision_note: "  Not enough sales yet. " });
    const seven = creditLineCase(base({ lines: [rejected] }));
    expect(seven).toMatchObject({ case: 7, action: "request", reason: "Not enough sales yet." });
    expect(seven.line).toContain("Last request not approved");
    expect(creditLineCase(base({ lines: [line({}), rejected] }))).toMatchObject({ case: 8, reason: "Not enough sales yet." });
    expect(creditLineCase(base({ lines: [line({}), rejected, pending] })).reason).toBeUndefined();
    expect(creditLineCase(base({ lines: [{ ...rejected, decision_note: null }] })).reason).toBeNull();
    expect(creditLineCase(base({ lines: [] })).reason).toBeUndefined();
  });
  it("the reason stays on the row while the server asks for a new signature (MESITA-5895)", () => {
    const rejected = line({ id: "r1", seq: null, state: "rejected", kind: "signed", usd_cents: 1_000_000, signed_at: "2026-12-01T10:00:00Z", decided_at: "2026-12-01T12:00:00Z", decision_note: "Not enough sales yet." });
    const blocked = catalog({ can_request: false, blocked_by: "needs_contract" });
    expect(creditLineCase(base({ agreementSigned: false, lines: [line({}), rejected], catalog: blocked }))).toMatchObject({ case: 8, action: "none", reason: "Not enough sales yet." });
    expect(creditLineCase(base({ agreementSigned: false, lines: [rejected], catalog: blocked }))).toMatchObject({ case: 4, reason: "Not enough sales yet." });
    expect(creditLineCase(base({ agreementSigned: false, lines: [line({})], catalog: blocked })).reason).toBeUndefined();
  });
});

describe("termsChangedSinceLastLine (MESITA-5849)", () => {
  const signed = (o: Partial<CreditLineView>) => line({ kind: "signed", fx_source: "ecb", terms_version: "credit-2026-12", ...o });
  const shown = catalog({ terms: { version: "credit-2026-12-2", text: "Terms" } });
  it("a place whose last signed line is at an older version reads the notice", () => {
    expect(termsChangedSinceLastLine([signed({})], shown)).toBe(true);
    // The last one decides, whatever its state.
    expect(termsChangedSinceLastLine([
      signed({ id: "a", terms_version: "credit-2026-12-2", signed_at: "2026-12-01T00:00:00Z" }),
      signed({ id: "b", state: "rejected", seq: null, signed_at: "2026-12-03T00:00:00Z" }),
    ], shown)).toBe(true);
  });
  it("a place with no signed line, or whose last one is at the shown version, does not", () => {
    expect(termsChangedSinceLastLine([], shown)).toBe(false);
    expect(termsChangedSinceLastLine([line({})], shown)).toBe(false);
    expect(termsChangedSinceLastLine([signed({ terms_version: "credit-2026-12-2" })], shown)).toBe(false);
    expect(termsChangedSinceLastLine([
      signed({ id: "a", signed_at: "2026-12-01T00:00:00Z" }),
      signed({ id: "b", terms_version: "credit-2026-12-2", signed_at: "2026-12-03T00:00:00Z" }),
    ], shown)).toBe(false);
    expect(termsChangedSinceLastLine([signed({})], null)).toBe(false);
  });
});
