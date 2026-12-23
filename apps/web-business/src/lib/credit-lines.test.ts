// The balance limit (MESITA-5432, MESITA-7407): the money decisions behind the
// Balance limit row and the request dialog. A money flow under the MVP test
// rule: which action a place is offered, and whether a retry replays or renews
// the request.
import { describe, expect, it } from "vitest";
import { moneyLabel } from "@mesita/place-profile/lib/money";
import en from "@/i18n/locales/credit/en.json";
import esMX from "@/i18n/locales/credit/es-MX.json";
import { createConsoleI18n } from "@/i18n/config";
import { afterSend, blockSentence, closedReason, creditLineCase, money, REQUEST_LIMIT, retryDay, TERMS_CHANGED, type CreditLineCaseInputs, type CreditLineCatalog, type CreditLineView } from "./credit-lines";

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
  it("terms_changed refetches the terms, opens them and waits for a new tap (MESITA-5849)", () => {
    expect(afterSend({ ok: false, error: "The credit line terms changed. Reload the page to read them and sign again", code: "terms_changed", extra: { terms_version: "credit-2026-12-2" } })).toEqual({
      close: false, newRequestId: true, refresh: true, openTerms: true, dialogError: TERMS_CHANGED, pageError: null,
    });
  });
  it("a size the server refuses refetches the sizes, keeps the id and reads in the owner's language with both amounts (MESITA-5956)", () => {
    const locked = { ok: false as const, error: "server text", code: "size_locked", extra: { needs_usd_cents: 1_000_000 } };
    expect(afterSend(locked, { usdCents: 10_000_000 })).toMatchObject({ close: false, newRequestId: false, refresh: true, dialogError: "US$100,000 opens once your Prepaid capacity is US$10,000" });
    expect(afterSend(locked, { usdCents: 10_000_000, t: createConsoleI18n("es-MX").t }).dialogError).toBe("US$100,000 se abre cuando tu Prepaid capacity sea de US$10,000");
    // No size named, or no size sent: the server's sentence.
    expect(afterSend({ ...locked, extra: null }, { usdCents: 10_000_000 }).dialogError).toBe("server text");
    expect(afterSend(locked).dialogError).toBe("server text");
    expect(afterSend({ ok: false, error: "server text", code: "limit_not_higher" })).toMatchObject({ close: false, newRequestId: false, refresh: true, dialogError: en.notHigher });
  });
  it("a closed size reads by the server's code (MESITA-5956)", () => {
    const size = { usd_cents: 1_000_000, local_cents: 18_000_000, open: false };
    expect(closedReason({ ...size, closed_code: "needs_smaller", needs_usd_cents: 100_000 })).toEqual({ key: "credit.sizeOpensOnce", values: { amount: "US$10,000", needs: "US$1,000" } });
    expect(closedReason({ ...size, closed_code: "lines_unread", needs_usd_cents: null })).toEqual({ key: "credit.linesUnread", values: {} });
    expect(closedReason({ ...size, closed_code: null, needs_usd_cents: null })).toEqual({ key: "credit.sizeClosed", values: { amount: "US$10,000" } });
  });
  it("request_limit stays open with the limit sentence and the day a slot frees, nothing refetched (MESITA-5766, MESITA-5895)", () => {
    expect(afterSend({ ok: false, error: "server text", code: "request_limit", extra: { retry_at: "2027-01-03T12:00:00Z" } })).toEqual({
      close: false, newRequestId: false, refresh: false, openTerms: false, dialogError: REQUEST_LIMIT, pageError: null, limitRetryAt: "2027-01-03T12:00:00Z",
    });
    expect(afterSend({ ok: false, error: "server text", code: "request_limit", extra: null }).limitRetryAt).toBeNull();
  });
  it("the limit sentence is one catalog key in both languages, each naming the day (MESITA-5895)", () => {
    for (const catalog of [en, esMX]) {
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

const line = (o: Partial<CreditLineView>): CreditLineView => ({
  id: "l1", seq: 1, state: "live", kind: "signed", usd_cents: 100_000, raises_from_usd_cents: 0, currency: "MXN", local_cents: 1_800_000,
  fx_rate: "18", fx_date: "2026-11-28", fx_source: "ecb", fee_min_bps: 0, fee_max_bps: 1000, fee_bps: 500,
  terms_version: "balance-2026-12", signed_at: "2026-11-29T12:00:00Z", signed_by_email: null, decided_at: "2026-11-29T12:00:00Z",
  decision_note: null, ended_at: null, end_note: null, used_cents: 0, remaining_cents: 1_800_000, ...o,
});
const option = (usd: number, open: boolean, closed_code: CreditLineCatalog["options"][number]["closed_code"] = null) => ({
  usd_cents: usd, local_cents: usd * 18, open, needs_usd_cents: null, closed_code,
});
const catalog = (o: Partial<CreditLineCatalog> = {}): CreditLineCatalog => ({
  currency: "MXN", supported: true, fx: { rate: "18.0000", rate_date: "2026-11-28", source: "ecb" }, fx_error: null,
  options: [option(100_000, false, "held"), option(1_000_000, true)], fee: { min_bps: 0, max_bps: 1000, fee_bps: 500 },
  terms: { version: "balance-2026-12", text: "Terms" }, can_request: true, blocked_by: null, signer: { name: "Pat", email: null }, ...o,
});
const base = (o: Partial<CreditLineCaseInputs> = {}): CreditLineCaseInputs => ({
  limit: { limit_cents: 1_800_000, outstanding_cents: 900_000, fee_bps: 0 },
  lines: [line({})], catalog: catalog(), currency: "MXN", agreementSigned: true,
  formatDay: (iso) => (iso ? iso.slice(0, 10) : ""), ...o,
});
const pending = line({ id: "p1", seq: null, state: "pending", usd_cents: 1_000_000, raises_from_usd_cents: 100_000, local_cents: 16_200_000, signed_at: "2026-12-02T10:00:00Z", decided_at: null });
const rejected = line({ id: "r1", seq: null, state: "rejected", usd_cents: 1_000_000, signed_at: "2026-12-01T10:00:00Z", decided_at: "2026-12-01T12:00:00Z", decision_note: "  Not enough sales yet. " });

describe("creditLineCase", () => {
  it("an unread limit, an unread catalog or an unsupported currency offers nothing to send", () => {
    expect(creditLineCase(base({ limit: null }))).toMatchObject({ state: null, action: "none" });
    expect(creditLineCase(base({ catalog: null }))).toMatchObject({ action: "none" });
    expect(creditLineCase(base({ catalog: catalog({ supported: false }) }))).toMatchObject({ action: "none", link: { label: "Contact Mesita" } });
  });
  it("terms not accepted send the owner to them, never to a dead request; a live limit still reads", () => {
    expect(creditLineCase(base({ agreementSigned: false, lines: [] }))).toMatchObject({ action: "none", link: { href: "#loyalty-cards-agreement" } });
    const c = creditLineCase(base({ agreementSigned: false }));
    expect(c).toMatchObject({ state: { label: "Live" }, action: "none", link: { href: "#loyalty-cards-agreement" } });
    expect(c.line).toContain("US$1,000");
  });
  it("no limit offers the request to the owner alone, with or without Stripe", () => {
    expect(creditLineCase(base({ lines: [] }))).toMatchObject({ action: "request" });
    expect(creditLineCase(base({ lines: [], catalog: catalog({ blocked_by: "not_owner" }) }))).toMatchObject({ action: "none" });
  });
  it("a live limit offers a higher one while a size is open", () => {
    expect(creditLineCase(base())).toMatchObject({ state: { label: "Live" }, action: "request_more", line: "US$1,000" });
    expect(creditLineCase(base({ catalog: catalog({ options: [option(1_000_000, false, "held")] }) }))).toMatchObject({ action: "none" });
    expect(creditLineCase(base({ catalog: catalog({ blocked_by: "not_owner" }) }))).toMatchObject({ action: "none" });
  });
  it("a waiting request offers Withdraw to the owner, live limit or not", () => {
    expect(creditLineCase(base({ lines: [pending] }))).toMatchObject({ state: { label: "Pending" }, action: "withdraw" });
    const c = creditLineCase(base({ lines: [line({}), pending], catalog: catalog({ blocked_by: "pending_exists" }) }));
    expect(c).toMatchObject({ state: { label: "Live" }, action: "withdraw" });
    expect(c.line).toContain("US$10,000 requested");
    expect(creditLineCase(base({ lines: [pending], catalog: catalog({ blocked_by: "not_owner" }) }))).toMatchObject({ action: "none" });
  });
  it("an approved limit waiting for Stripe offers nothing and never reads Live", () => {
    expect(creditLineCase(base({ lines: [line({ state: "approved" })], catalog: catalog({ blocked_by: "approved_waiting" }) }))).toMatchObject({ state: { label: "Approved" }, action: "none" });
  });
  it("a rejected last request carries Mesita's note and can be sent again; a newer request carries none (MESITA-5604)", () => {
    expect(creditLineCase(base({ lines: [rejected] }))).toMatchObject({ state: { label: "Not approved" }, action: "request", reason: "Not enough sales yet." });
    expect(creditLineCase(base({ lines: [line({}), rejected] }))).toMatchObject({ state: { label: "Live" }, action: "request_more", reason: "Not enough sales yet." });
    expect(creditLineCase(base({ lines: [line({}), rejected, pending] })).reason).toBeNull();
    expect(creditLineCase(base({ lines: [{ ...rejected, decision_note: null }] })).reason).toBeNull();
  });
  it("every refusal the server can give has its sentence", () => {
    expect(blockSentence("needs_contract")).toBe(en.block.needs_contract);
    expect(blockSentence("approved_waiting")).toBe(en.block.approved_waiting);
    expect(blockSentence(null)).toBeNull();
  });
});
