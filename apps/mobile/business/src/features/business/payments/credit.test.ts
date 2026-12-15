// Money (MESITA-6382, the twin of web-business credit-lines.test.ts and
// credit-questionnaire.test.ts): a credit line request is signed once per
// request id, and a send with no answer replays the same id. Under the MVP
// test rule: unwanted money writes.
import { afterSend, answersFromDraft, creditLineCase, REQUEST_LIMIT, TERMS_CHANGED, type CreditLineView, type Question } from "./credit";

const t = (key: string) => key;
const say = { blank: (l: string) => `blank ${l}`, whole: (l: string) => `whole ${l}` };

describe("after a credit line send", () => {
  it("closes, refreshes and takes a new id on the server's yes", () => {
    expect(afterSend({ ok: true })).toMatchObject({ close: true, newRequestId: true, refresh: true });
  });

  it("keeps the same id when nothing answered, so a retry replays it", () => {
    expect(afterSend({ ok: false, error: "No answer.", code: null })).toMatchObject({ close: false, newRequestId: false, refresh: true, dialogError: "No answer." });
  });

  it("takes a new id when the rate or the terms changed, and opens the terms", () => {
    expect(afterSend({ ok: false, error: "x", code: "rate_changed", extra: {} })).toMatchObject({ newRequestId: true, refresh: true });
    expect(afterSend({ ok: false, error: "x", code: "terms_changed" })).toMatchObject({ newRequestId: true, openTerms: true, dialogError: TERMS_CHANGED });
  });

  it("closes on a request already waiting and says so on the page", () => {
    expect(afterSend({ ok: false, error: "Waiting.", code: "pending_exists" })).toMatchObject({ close: true, newRequestId: false, pageError: "Waiting." });
  });

  it("stays open on the month's limit with the day a slot frees", () => {
    expect(afterSend({ ok: false, error: "x", code: "request_limit", extra: { retry_at: "2027-01-03T00:00:00Z" } })).toMatchObject({
      close: false,
      refresh: false,
      dialogError: REQUEST_LIMIT,
      limitRetryAt: "2027-01-03T00:00:00Z",
    });
  });
});

describe("the questionnaire's answers", () => {
  const qs: Question[] = [
    { key: "legal_name", label: "Legal name", kind: "text", max: 80 },
    { key: "average_bill", label: "Average bill", kind: "integer", min: 0, max: 100000 },
    { key: "invoices", label: "Invoices", kind: "boolean" },
  ];

  it("stops at the first blank, in the list's order", () => {
    expect(answersFromDraft(qs, { legal_name: " ", invoices: true }, say)).toEqual({ ok: false, field: "legal_name", error: "blank Legal name" });
  });

  it("sends text trimmed and a whole number as a number", () => {
    expect(answersFromDraft(qs, { legal_name: " Taco SA ", average_bill: "250", invoices: false }, say)).toEqual({ ok: true, answers: { legal_name: "Taco SA", average_bill: 250, invoices: false } });
  });
});

describe("the credit line row", () => {
  const line = (over: Partial<CreditLineView>): CreditLineView =>
    ({ id: "l1", seq: null, state: "pending", kind: "signed", usd_cents: 100000, currency: "MXN", local_cents: 1800000, signed_at: "2026-12-01T00:00:00Z", decision_note: null, decided_at: null, ...over }) as CreditLineView;
  const base = { limit: { limit_cents: 0, outstanding_cents: 0, fee_bps: null }, catalog: null, currency: "MXN", takesCards: true, agreementSigned: true, now: Date.parse("2026-12-08"), formatDay: () => "1 Dec", t };

  it("offers Withdraw only on a request still waiting, never Request beside it", () => {
    const c = creditLineCase({ ...base, lines: [line({})], catalog: { blocked_by: null } as never });
    expect([c.case, c.action]).toEqual([6, "withdraw"]);
  });

  it("asks for Stripe before anything else", () => {
    expect(creditLineCase({ ...base, takesCards: false, lines: [] }).link?.to).toBe("stripe");
  });
});
